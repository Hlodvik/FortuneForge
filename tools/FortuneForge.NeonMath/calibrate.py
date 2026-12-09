"""Fit native seed books; no game rules or payouts are implemented here."""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import csr_matrix, hstack, vstack

REFERENCE_SHA256 = "5b84b967091f8f357bb95e932032fd541e5cad542a7983b5f4df97447d3745ba"
KEYS = ["base", "car"] + [f"disco-{r}-{m}" for r in range(1, 13) for m in [1, 2, 3, 5]]
EDGES = sorted(set(list(range(0, 1001, 10)) + [1040, 1050, 2000, 5000,
    10000, 13890, 13900, 25000, 53240, 53250, 100000, 151250, 151260, 156000, 250000, 500000, 1499990, 1500000]))


def reference(path: Path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != REFERENCE_SHA256:
        raise ValueError("The supplied frozen reference does not match its designated SHA256.")
    with path.open(newline="") as source:
        rows = [(int(r["payoutHundredthsOfBaseWager"]), int(r["weight"])) for r in csv.DictReader(source)]
    total = sum(weight for _, weight in rows)
    return [(value, weight / total) for value, weight in rows]


def features(mass):
    return np.array([
        sum(p * v / 100 for v, p in mass),
        sum(p * (v / 100) ** 2 for v, p in mass),
        sum(p for v, p in mass if v > 0),
        sum(p for v, p in mass if v > 100),
        sum(p for v, p in mass if v == 100),
        sum(p for v, p in mass if v == 1500000),
    ])


def buckets(mass):
    result = np.zeros(len(EDGES))
    for value, probability in mass:
        result[np.searchsorted(EDGES, value, side="left")] += probability
    return result


def quantile_values(mass):
    result = {}
    for q in [.5, .9, .95, .99, .999, .9999, .99999]:
        cumulative = 0.
        for value, probability in sorted(mass):
            cumulative += probability
            if cumulative >= q - 1e-12:
                result[str(q)] = value / 100
                break
    return result


def load_groups(paths, exclusions=None):
    candidates = []
    for path in paths:
        with path.open() as source:
            candidates.extend(json.loads(line) for line in source)
    excluded_fingerprints = {c["fingerprint"] for c in candidates
        if exclusions and (c["book"], c["seed"], tuple(c["stops"])) in exclusions}
    # Native Disco physics is independent of the remaining-play counter. Union
    # stages 2..12 by tier; stage1 metadata resets its tier and cannot be used to
    # infer a nonterminal transition. No gameplay is recomputed or approximated.
    tier_pool = {m: {} for m in [1, 2, 3, 5]}
    terminal_pool = {m: {} for m in [1, 2, 3, 5]}
    plain = []
    for candidate in candidates:
        if candidate["book"] not in KEYS or not 0 < candidate["seed"] <= 0xffffffff or len(candidate["stops"]) != 5:
            raise ValueError("Invalid native candidate identity.")
        if candidate["nextMultiplier"] not in [1, 2, 3, 5] or any(stop < 0 for stop in candidate["stops"]):
            raise ValueError("Invalid native stop or Disco tier.")
        if candidate["respinReel"] is not None and (candidate["book"] != "car" or not -1 <= candidate["respinReel"] < 5):
            raise ValueError("Invalid native Car refill offer.")
        if candidate["book"] == "base" and candidate["carAward"] and candidate["discoAward"]:
            raise ValueError("Base native candidates must activate Car and Disco exclusively.")
        if candidate["book"] == "car" and candidate["discoAward"]:
            raise ValueError("Car POWER candidates violate the calibrated Disco flow.")
        if candidate["book"].startswith("disco-") and (candidate["carAward"] or candidate["discoAward"]):
            raise ValueError("Disco candidates cannot grant another special state.")
        if candidate["book"] == "car" and candidate["fingerprint"] in excluded_fingerprints:
            continue
        if not candidate["book"].startswith("disco-"):
            plain.append(candidate)
            continue
        remaining, multiplier = map(int, candidate["book"].split("-")[1:])
        pool = terminal_pool if remaining == 1 else tier_pool
        pool[multiplier].setdefault(candidate["fingerprint"], candidate)
    candidates = plain
    for key in KEYS[2:]:
        remaining, multiplier = map(int, key.split("-")[1:])
        pool = dict(tier_pool[multiplier])
        if remaining == 1:
            pool.update(terminal_pool[multiplier])
        candidates.extend(dict(c, book=key, nextMultiplier=1 if remaining == 1 else c["nextMultiplier"])
                          for c in pool.values())
    pooled = {}
    seen = set()
    for c in candidates:
        native_identity = (c["book"], c["seed"], tuple(c["stops"]))
        if native_identity in seen:
            continue
        seen.add(native_identity)
        identity = (c["book"], c["carAward"], c["discoAward"], c["nextMultiplier"],
                    c["respinReel"] is not None and c["respinReel"] >= 0,
                    c.get("nitroArmed", False), c.get("nitroExpanded", False), c.get("nitroChoice", False),
                    tuple((p["payoutHundredths"], p["weight"]) for p in c["payouts"]))
        if identity not in pooled:
            if not c["payouts"] or any(p["weight"] <= 0 for p in c["payouts"]):
                raise ValueError("Native payout PMF weights must be positive.")
            denominator = sum(p["weight"] for p in c["payouts"])
            mass = [(p["payoutHundredths"], p["weight"] / denominator) for p in c["payouts"]]
            if any(v < 0 or v > 1500000 or v % 10 != 0 for v, _ in mass):
                raise ValueError("Candidate payout is outside the native target support.")
            pooled[identity] = dict(book=c["book"], car=c["carAward"], disco=c["discoAward"],
                                   next=c["nextMultiplier"], loss=c["respinReel"] is not None and c["respinReel"] >= 0,
                                   armed=c.get("nitroArmed", False), expanded=c.get("nitroExpanded", False),
                                   choice=c.get("nitroChoice", False),
                                   mass=mass, metrics=features(mass), buckets=buckets(mass), variants=[])
        pooled[identity]["variants"].append(dict(seed=c["seed"], stops=c["stops"], respinReel=c["respinReel"]))
    groups = list(pooled.values())
    missing = set(KEYS) - {g["book"] for g in groups}
    if missing:
        raise ValueError(f"Missing native candidate books: {sorted(missing)}")
    return groups


def solve(groups, target, target_buckets, target_mass, args):
    n = len(groups)
    k = len(EDGES)
    metrics = np.array([g["metrics"] for g in groups]).T
    bucket_matrix = np.array([g["buckets"] for g in groups]).T
    base = np.array([g["book"] == "base" for g in groups], dtype=float)
    car = np.array([g["book"] == "car" for g in groups], dtype=float)
    disco = np.array([g["book"].startswith("disco-") for g in groups], dtype=float)
    base_car = np.array([g["book"] == "base" and g["car"] for g in groups], dtype=float)
    base_disco = np.array([g["book"] == "base" and g["disco"] for g in groups], dtype=float)
    retrigger = np.array([g["book"] == "car" and g["car"] for g in groups], dtype=float)
    equations = [np.ones(n), car - 7 * base_car - 7 * retrigger,
                 base_car + base_disco - base / args.entry_interval]
    rhs = [1.0, 0.0, 0.0]
    for key in KEYS[2:]:
        remaining, multiplier = map(int, key.split("-")[1:])
        row = np.array([g["book"] == key for g in groups], dtype=float)
        if remaining == 12 and multiplier == 1:
            row -= base_disco
        if remaining < 12:
            row -= np.array([g["book"].startswith(f"disco-{remaining + 1}-") and g["next"] == multiplier
                             for g in groups], dtype=float)
        equations.append(row)
        rhs.append(0.0)
    for index, value in enumerate(target):
        equations.append(metrics[index] / value)
        rhs.append(1.0)
    # Absolute bucket errors are auxiliary variables. Their relative weighting
    # prevents the large zero atom from obscuring the rare payout tail.
    aeq = np.pad(np.array(equations), ((0, 0), (0, k)))
    aub = np.vstack([
        np.hstack([bucket_matrix, -np.eye(k)]),
        np.hstack([-bucket_matrix, -np.eye(k)]),
        np.pad((args.min_car_share * base / args.entry_interval - base_car)[None, :], ((0, 0), (0, k))),
        np.pad((base_car - args.max_car_share * base / args.entry_interval)[None, :], ((0, 0), (0, k))),
        np.pad((retrigger - args.max_car_retrigger * car)[None, :], ((0, 0), (0, k))),
        np.pad((args.min_car_retrigger * car - retrigger)[None, :], ((0, 0), (0, k))),
    ])
    bub = np.r_[target_buckets, -target_buckets, 0., 0., 0., 0.]
    mode_rows = []
    for mode, feature, minimum, maximum in [(car, 0, args.car_mean_min, args.car_mean_max),
                                           (car, 2, args.car_hit_min, args.car_hit_max),
                                           (car, 3, args.car_profit_min, args.car_profit_max),
                                           (disco, 0, args.disco_mean_min, args.disco_mean_max),
                                           (disco, 2, args.disco_hit_min, args.disco_hit_max)]:
        if minimum is not None:
            mode_rows.append(np.pad(mode * (minimum - metrics[feature]), (0, k)))
        if maximum is not None:
            mode_rows.append(np.pad(mode * (metrics[feature] - maximum), (0, k)))
    for name, minimum, maximum in [("loss", args.car_loss_min, None),
                                   ("armed", args.car_armed_min, args.car_armed_max),
                                   ("expanded", args.car_expanded_min, args.car_expanded_max),
                                   ("choice", args.car_choice_min, None)]:
        selected = np.array([g[name] for g in groups], dtype=float)
        mode_rows.append(np.pad(car * (minimum - selected), (0, k)))
        if maximum is not None:
            mode_rows.append(np.pad(car * (selected - maximum), (0, k)))
    if mode_rows:
        aub = np.vstack([aub, mode_rows])
        bub = np.r_[bub, np.zeros(len(mode_rows))]
    for q_text, value in quantile_values(target_mass).items():
        q = float(q_text)
        if q < .9:
            continue
        low, high = value * 100 * (1 - args.quantile_tolerance), value * 100 * (1 + args.quantile_tolerance)
        lower_cdf = np.array([sum(p for v, p in g["mass"] if v <= low) for g in groups])
        upper_cdf = np.array([sum(p for v, p in g["mass"] if v <= high) for g in groups])
        aub = np.vstack([aub, np.pad(lower_cdf, (0, k)), np.pad(-upper_cdf, (0, k))])
        bub = np.r_[bub, q - 1e-8, -(q + 1e-8)]
    # Capacity is conditional on its book's paid-state mass. Expanding each
    # profile uniformly over its variants then caps any native outcome's share.
    cap_groups, cap_limits, cap_books = [], [], []
    for index, group in enumerate(groups):
        variants = len(group["variants"])
        limit = variants / args.minimum_variants
        if group["book"] == "car" and group["loss"]:
            limit = min(limit, args.max_loss_share * variants)
        if limit < 1:
            cap_groups.append(index)
            cap_limits.append(limit)
            cap_books.append(KEYS.index(group["book"]))
    aub = csr_matrix(aub)
    if cap_groups:
        membership = csr_matrix((np.ones(n), ([KEYS.index(g["book"]) for g in groups], np.arange(n))), shape=(len(KEYS), n))
        selection = csr_matrix((-np.array(cap_limits), (np.arange(len(cap_groups)), cap_books)), shape=(len(cap_groups), len(KEYS)))
        identity = csr_matrix((np.ones(len(cap_groups)), (np.arange(len(cap_groups)), cap_groups)), shape=(len(cap_groups), n))
        caps = hstack([selection @ membership + identity, csr_matrix((len(cap_groups), k))], format="csr")
        aub = vstack([aub, caps], format="csr")
        bub = np.r_[bub, np.zeros(len(cap_groups))]
    objective = np.r_[np.zeros(n), 1 / np.maximum(target_buckets, 1e-5)]
    result = linprog(objective, A_ub=csr_matrix(aub), b_ub=bub,
                     A_eq=csr_matrix(aeq), b_eq=rhs, bounds=(0, None), method="highs",
                     options={"dual_feasibility_tolerance": 1e-9, "primal_feasibility_tolerance": 1e-9})
    if not result.success:
        raise RuntimeError(f"Native book calibration failed: {result.message}")
    return result.x[:n], result.fun


def integer_weights(probabilities, total):
    quotas = np.array(probabilities) * total
    weights = np.floor(quotas).astype(np.int64)
    remainder = int(total - weights.sum())
    order = np.argsort(-(quotas - weights), kind="stable")
    weights[order[:remainder]] += 1
    return weights


def export(groups, masses, requested_total):
    books, conditional = {}, {}
    for key in KEYS:
        indices = [i for i, g in enumerate(groups) if g["book"] == key]
        occupancy = sum(masses[i] for i in indices)
        probabilities = [masses[i] / occupancy for i in indices] if occupancy > 1e-12 else [1 / len(indices)] * len(indices)
        total = requested_total
        jackpot_probability = sum(p * groups[i]["metrics"][5] for i, p in zip(indices, probabilities))
        if jackpot_probability > 0 and occupancy > 1e-12:
            jackpot_tickets = max(1, round(jackpot_probability * requested_total))
            aligned_total = round(jackpot_tickets / jackpot_probability)
            if 0 < aligned_total <= 2_147_483_647:
                total = aligned_total
        weights = integer_weights(probabilities, total)
        entries, selected = [], []
        for index, weight in zip(indices, weights):
            if weight == 0:
                continue
            group = groups[index]
            variants = group["variants"]
            per_variant, extra = divmod(int(weight), len(variants))
            for ordinal, variant in enumerate(variants):
                assigned = per_variant + (ordinal < extra)
                if assigned:
                    entries.append(dict(seed=variant["seed"], stops=variant["stops"], weight=assigned))
            selected.append((group, int(weight) / total))
        if sum(e["weight"] for e in entries) != total or not entries:
            raise ValueError("Book weights failed integer conservation.")
        books[key], conditional[key] = entries, selected
    return books, conditional


def evaluate(conditional):
    car_entry = sum(p for g, p in conditional["base"] if g["car"])
    disco_entry = sum(p for g, p in conditional["base"] if g["disco"])
    retrigger = sum(p for g, p in conditional["car"] if g["car"])
    if retrigger >= 1 / 7:
        raise ValueError("The rounded Car reproduction rate does not terminate.")
    visits = defaultdict(float, {"base": 1., "car": 7 * car_entry / (1 - 7 * retrigger), "disco-12-1": disco_entry})
    for remaining in range(12, 1, -1):
        for multiplier in [1, 2, 3, 5]:
            key = f"disco-{remaining}-{multiplier}"
            for group, probability in conditional[key]:
                visits[f"disco-{remaining - 1}-{group['next']}"] += visits[key] * probability
    paid_per_base = sum(visits.values())
    occupancy = {key: visits[key] / paid_per_base for key in KEYS}
    mass = defaultdict(float)
    for key in KEYS:
        for group, probability in conditional[key]:
            for value, p in group["mass"]:
                mass[value] += occupancy[key] * probability * p
    distribution = sorted(mass.items())
    metrics = features(distribution)
    book_metrics = {key: sum((p * g["metrics"] for g, p in conditional[key]), start=np.zeros(6)) for key in KEYS}
    modes = {}
    for family in ["base", "car", "disco"]:
        keys = [key for key in KEYS if key == family or family == "disco" and key.startswith("disco-")]
        occupied = sum(occupancy[key] for key in keys)
        mode = sum((occupancy[key] * book_metrics[key] for key in keys), start=np.zeros(6)) / occupied
        modes[family] = dict(occupancy=occupied, mean=float(mode[0]), secondMoment=float(mode[1]),
                            sd=float(np.sqrt(mode[1]-mode[0]**2)), hit=float(mode[2]), profit=float(mode[3]))
    car_features = {name: sum(p for g, p in conditional["car"] if g[name]) for name in ["loss", "armed", "expanded", "choice"]}
    quantiles = quantile_values(distribution)
    return dict(metrics=metrics.tolist(), variance=metrics[1] - metrics[0] ** 2,
                sd=float(np.sqrt(metrics[1] - metrics[0] ** 2)), quantiles=quantiles,
                paidPerBase=paid_per_base, occupancy=occupancy,
                modes=modes, carPaidPlaysPerEntry=7 / (1 - 7 * retrigger),
                carFeatures=car_features,
                discoPaidPlaysPerEntry=sum(visits[key] for key in KEYS if key.startswith("disco-")) / disco_entry,
                discoTerminalOutflowPerBase=sum(visits[f"disco-1-{m}"] for m in [1, 2, 3, 5]),
                baseCar=car_entry, baseDisco=disco_entry,
                entryInterval=1 / (car_entry + disco_entry), carRetrigger=retrigger,
                buckets=buckets(distribution).tolist()), distribution


def validate_rounded(actual, target, target_mass, books, args):
    tolerances = [5e-6, .01, 2e-7, 2e-7, 2e-7, 1e-5 * target[5]]
    for index, (observed, expected, tolerance) in enumerate(zip(actual["metrics"], target, tolerances)):
        if abs(observed - expected) > tolerance:
            raise ValueError(f"Rounded target metric {index} exceeds tolerance: {observed} vs {expected}.")
    if abs(actual["entryInterval"] - args.entry_interval) > .0001:
        raise ValueError("Rounded base special-entry interval exceeds tolerance.")
    share = actual["baseCar"] / (actual["baseCar"] + actual["baseDisco"])
    if not args.min_car_share - 1e-7 <= share <= args.max_car_share + 1e-7:
        raise ValueError("Rounded special-entry split exceeds its pacing bounds.")
    if not args.min_car_retrigger - 1e-8 <= actual["carRetrigger"] <= args.max_car_retrigger + 1e-8:
        raise ValueError("Rounded Car reproduction exceeds its subcritical bounds.")
    for family in ["car", "disco"]:
        for name in ["mean", "hit"] + (["profit"] if family == "car" else []):
            lower, upper = getattr(args, f"{family}_{name}_min"), getattr(args, f"{family}_{name}_max")
            if not lower - 5e-6 <= actual["modes"][family][name] <= upper + 5e-6:
                raise ValueError(f"Rounded {family} {name} exceeds its quality bounds.")
    for feature in ["loss", "armed", "expanded", "choice"]:
        if actual["carFeatures"][feature] < getattr(args, f"car_{feature}_min") - 1e-8:
            raise ValueError(f"Rounded Car {feature} interaction is underrepresented.")
    for feature in ["armed", "expanded"]:
        if actual["carFeatures"][feature] > getattr(args, f"car_{feature}_max") + 1e-8:
            raise ValueError(f"Rounded Car {feature} interaction exceeds its bound.")
    for q, value in quantile_values(target_mass).items():
        if float(q) >= .9 and not value * (1-args.quantile_tolerance) <= actual["quantiles"][q] <= value * (1+args.quantile_tolerance):
            raise ValueError(f"Rounded return quantile {q} exceeds its shape tolerance.")
    if abs(actual["discoPaidPlaysPerEntry"] - 12) > 1e-10 or abs(actual["discoTerminalOutflowPerBase"] - actual["baseDisco"]) > 1e-10:
        raise ValueError("Rounded Disco stage conservation failed.")
    for key, entries in books.items():
        total = sum(e["weight"] for e in entries)
        if not 0 < total <= 2_147_483_647 or any(e["weight"] <= 0 for e in entries):
            raise ValueError("Rounded book total or native-entry weight is invalid.")
        if max(e["weight"] for e in entries) / total > 1 / args.minimum_variants + 1e-8:
            raise ValueError(f"Rounded {key} native concentration exceeds its limit.")
    if actual.get("maximumCarLossEntryShare", 1 / args.minimum_variants) > args.max_loss_share + 1e-8:
        raise ValueError("Rounded losing Car native concentration exceeds its specific limit.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidates", type=Path, nargs="+", required=True)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--entry-interval", type=float, default=30.)
    parser.add_argument("--min-car-share", type=float, default=.4)
    parser.add_argument("--max-car-share", type=float, default=.7)
    parser.add_argument("--min-car-retrigger", type=float, default=.005)
    parser.add_argument("--max-car-retrigger", type=float, default=.03)
    parser.add_argument("--max-loss-share", type=float, default=.075)
    parser.add_argument("--minimum-variants", type=int, default=64)
    parser.add_argument("--car-mean-min", type=float, default=1.3)
    parser.add_argument("--car-mean-max", type=float, default=1.8)
    parser.add_argument("--car-hit-min", type=float, default=.6)
    parser.add_argument("--car-hit-max", type=float, default=.8)
    parser.add_argument("--car-profit-min", type=float, default=.2)
    parser.add_argument("--car-profit-max", type=float, default=.5)
    parser.add_argument("--car-loss-min", type=float, default=.2)
    parser.add_argument("--car-armed-min", type=float, default=.3)
    parser.add_argument("--car-armed-max", type=float, default=.7)
    parser.add_argument("--car-expanded-min", type=float, default=.03)
    parser.add_argument("--car-expanded-max", type=float, default=.15)
    parser.add_argument("--car-choice-min", type=float, default=.01)
    parser.add_argument("--disco-mean-min", type=float, default=1.8)
    parser.add_argument("--disco-mean-max", type=float, default=3.)
    parser.add_argument("--disco-hit-min", type=float, default=.25)
    parser.add_argument("--disco-hit-max", type=float, default=.55)
    parser.add_argument("--quantile-tolerance", type=float, default=.05)
    parser.add_argument("--book-total", type=int, default=1_000_000_000)
    parser.add_argument("--exclude-choice-audits", type=Path, nargs="*", default=[])
    args = parser.parse_args()
    if not 0 < args.book_total <= 2_147_483_647:
        raise ValueError("Book total must fit positive Int32.")
    target_mass = reference(args.reference)
    target, target_buckets = features(target_mass), buckets(target_mass)
    exclusions = set()
    for audit_path in args.exclude_choice_audits:
        for finding in json.loads(audit_path.read_text())["findings"]:
            if finding["advantage"] > 1e-12 or finding.get("rejectFromNativeSupport", False):
                exclusions.add(("car", finding["seed"], tuple(finding["stops"])))
    groups = load_groups(args.candidates, exclusions)
    print(f"Loaded {len(groups):,} native payout/transition groups", flush=True)
    masses, objective = solve(groups, target, target_buckets, target_mass, args)
    books, conditional = export(groups, masses, args.book_total)
    actual, distribution = evaluate(conditional)
    loss_identities = {(v["seed"], tuple(v["stops"])) for g, _ in conditional["car"] if g["loss"] for v in g["variants"]}
    car_total = sum(e["weight"] for e in books["car"])
    actual["maximumCarLossEntryShare"] = max((e["weight"] / car_total for e in books["car"]
        if (e["seed"], tuple(e["stops"])) in loss_identities), default=0.)
    validate_rounded(actual, target, target_mass, books, args)
    summary = dict(referenceSha256=REFERENCE_SHA256,
                   choiceAssumption="Maximum exact native expected-value Car reel; maximum visible Nitro payout",
                   metricOrder=["meanPayoutPerPaidWager", "secondMoment", "payingProbability", "profitProbability",
                                "exactWagerProbability", "jackpotProbability"],
                   targetMetrics=target.tolist(), actual=actual,
                   targetBuckets=target_buckets.tolist(), bucketEdgesHundredths=EDGES,
                   binnedTotalVariationDistance=sum(abs(a-b) for a, b in zip(actual["buckets"], target_buckets)) / 2,
                   histogramIdentityClaim=False,
                   analyticalChecksPassed=True,
                   authoringConstraints={key: value for key, value in vars(args).items()
                                         if key not in ["candidates", "reference", "out", "exclude_choice_audits"]},
                   excludedNativeChoiceEntries=[dict(book=key, seed=seed, stops=list(stops)) for key, seed, stops in sorted(exclusions)],
                   choiceExclusionScope="All Car candidates sharing an offending native fingerprint",
                   relativeBucketErrorObjective=objective,
                   entries={key: len(value) for key, value in books.items()},
                   bookTotals={key: sum(e["weight"] for e in value) for key, value in books.items()},
                   maximumEntryShare={key: max(e["weight"] for e in value) / sum(e["weight"] for e in value)
                                      for key, value in books.items()},
                   candidateGroups=len(groups),
                   unreachableBooks=[key for key, value in actual["occupancy"].items() if value < 1e-12])
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(dict(bookId="neon-native-book-v22", referenceSha256=REFERENCE_SHA256,
                                       books=books), separators=(",", ":")) + "\n")
    args.out.with_suffix(".report.json").write_text(json.dumps(summary, indent=2) + "\n")
    policy = [dict(seed=v["seed"], stops=v["stops"], reel=v["respinReel"])
              for group, _ in conditional["car"] if group["loss"]
              for v in group["variants"] if v["respinReel"] is not None and v["respinReel"] >= 0]
    args.out.with_suffix(".respin-policy.json").write_text(json.dumps(
        dict(policy="maximum-exact-native-EV", wagerPoints=100, entries=policy), indent=2) + "\n")
    with args.out.with_suffix(".payout-mass.csv").open("w", newline="") as destination:
        writer = csv.writer(destination)
        writer.writerow(["payoutHundredthsOfWager", "probability"])
        writer.writerows(distribution)
    print(json.dumps(dict(target=target.tolist(), actual=actual["metrics"], sd=actual["sd"],
                          entryInterval=actual["entryInterval"], quantiles=actual["quantiles"],
                          entries=summary["entries"]), indent=2))


if __name__ == "__main__":
    main()
