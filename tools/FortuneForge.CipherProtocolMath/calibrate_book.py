"""Calibrate integer weights over original, complete native Nightwire cycles.

This is an offline authoring tool, never an interactive game or payout override.
The C# production-engine corpus supplies every seed and its genuine award. The
public reference supplies aggregate targets only; no reference boards are used.
Only the Python standard library is required. Every constraint is checked with
integers and rational arithmetic, independently of the constructive search.
"""

import argparse
import bisect
import csv
import hashlib
import json
import time
from collections import defaultdict
from fractions import Fraction
from pathlib import Path

BOOK_ID = "cipher-protocol-round-book-v1"
# Tenths of the wager; these boundaries also preserve the reference's published
# hit, break-even, profit, presentation-tier and extreme-tail probabilities.
BOUNDARIES = [0, 1, 10, 11, 20, 50, 100, 150, 250, 500, 1000, 5000, 10000, 150000, 150001]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def band(value):
    return bisect.bisect_right(BOUNDARIES, value) - 1


def reference_mass(path):
    result = {}
    with Path(path).open(newline="", encoding="utf-8-sig") as source:
        for row in csv.DictReader(source):
            hundredths = int(row["payoutHundredthsOfBaseWager"])
            if hundredths % 10:
                raise ValueError("Reference payout is outside the native tenth-wager lattice.")
            result[hundredths // 10] = int(row["weight"])
    return result


def nearest_projection(reference, support):
    """Preserve mass and first moment within each payout band when possible."""
    targets = defaultdict(Fraction)
    for value, weight in reference.items():
        available = support[band(value)]
        if not available:
            raise ValueError(f"No native complete cycle in payout band {band(value)}.")
        index = bisect.bisect_left(available, value)
        if index < len(available) and available[index] == value:
            targets[value] += weight
        elif index == 0:
            targets[available[0]] += weight
        elif index == len(available):
            targets[available[-1]] += weight
        else:
            low, high = available[index - 1], available[index]
            targets[low] += Fraction(weight * (high - value), high - low)
            targets[high] += Fraction(weight * (value - low), high - low)
    return targets


def solve(reference, native_values, seconds):
    started = time.perf_counter()
    support = defaultdict(list)
    for value in sorted(native_values):
        support[band(value)].append(value)
    projected = nearest_projection(reference, support)
    target_bands = defaultdict(int)
    for value, weight in reference.items():
        target_bands[band(value)] += weight

    first_moment = sum(value * weight for value, weight in reference.items())
    second_moment = sum(value * value * weight for value, weight in reference.items())
    weights = {value: int(projected.get(value, Fraction(0))) for value in sorted(native_values)}
    for index, mass in target_bands.items():
        residual = mass - sum(weights[value] for value in support[index])
        ranked = sorted(support[index], key=lambda value: (-(projected.get(value, Fraction(0)) - weights[value]), value))
        for value in ranked[:residual]:
            weights[value] += 1
    first_residual = first_moment - sum(value * weight for value, weight in weights.items())
    second_residual = second_moment - sum(value * value * weight for value, weight in weights.items())
    target_energy = second_residual - 3 * first_residual

    def low_correction(energy, mean):
        if energy % 2:
            return None
        changes = {1: energy // 2 - mean, 2: mean - energy, 3: energy // 2}
        return changes if all(value in weights and weights[value] + change >= 0 for value, change in changes.items()) else None

    correction = low_correction(target_energy, first_residual)
    chosen_moves = []
    if correction is None:
        # Two one-unit transfers within higher payout bands bring the squared
        # moment close enough for exact 0.1/0.2/0.3 corrections. Transfers preserve
        # their band's mass; the three low corrections preserve theirs. Thus
        # hit, profit and every requested tier/tail frequency remain unchanged.
        moves = sorted(((target - source) * (source + target - 3), target - source, source, target)
                       for index, values in support.items() if index >= 2
                       for source in values if weights[source] > 0
                       for target in values if target != source)
        energies = [move[0] for move in moves]
        best = None
        for offset, first in enumerate(moves):
            if offset % 1000 == 0 and time.perf_counter() - started > seconds:
                raise TimeoutError("Constructive calibration timed out; no approximate book was emitted.")
            index = bisect.bisect_left(energies, target_energy - first[0])
            for other in range(max(0, index - 12), min(len(moves), index + 13)):
                second = moves[other]
                low = low_correction(target_energy - first[0] - second[0],
                                     first_residual - first[1] - second[1])
                if low is None:
                    continue
                # The first two cumulative low-payout deviations equal delta1
                # and -delta3. Prefer the smallest such CDF disturbance.
                cdf_cost = max(abs(low[1]), abs(low[3]))
                if best is not None and cdf_cost > best[0][0]:
                    continue
                tail = defaultdict(int)
                for move in (first, second):
                    tail[move[2]] -= 1
                    tail[move[3]] += 1
                if any(weights[value] + change < 0 for value, change in tail.items()):
                    continue
                cost = sum(abs(change) for change in low.values()) + sum(
                    abs(change) * (1 + min(100, value // 100)) for value, change in tail.items())
                score = (cdf_cost, cost, first, second)
                if best is None or score < best[0]:
                    best = (score, low, tail)
        if best is None:
            raise ArithmeticError("No exact constructive calibration; enlarge the native corpus.")
        correction = best[1]
        chosen_moves = [{"from": move[2], "to": move[3], "weight": 1} for move in best[0][2:]]
        for value, change in best[2].items():
            weights[value] += change
    for value, change in correction.items():
        weights[value] += change
    return weights, {"algorithm": "Rational band projection, largest remainders, two unit transfers and exact lattice repair",
                     "status": "EXACT", "wallSeconds": time.perf_counter() - started,
                     "unitTransfers": chosen_moves,
                     "lowPayoutCorrections": {str(key): value for key, value in correction.items()}}


def distribute(buckets, weights):
    """Spread payout mass over native variants and native bonus/nonbonus mixes."""
    by_value = defaultdict(list)
    for bucket in buckets:
        by_value[bucket["cycleAwardTenths"]].append(bucket)
    entries = []
    for value, mass in sorted(weights.items()):
        if mass <= 0:
            continue
        groups = by_value[value]
        occurrence_total = sum(group["occurrences"] for group in groups)
        allocations = [mass * group["occurrences"] // occurrence_total for group in groups]
        residual = mass - sum(allocations)
        order = sorted(range(len(groups)), key=lambda i: (-(mass * groups[i]["occurrences"] % occurrence_total), i))
        for index in order[:residual]:
            allocations[index] += 1
        for group, group_mass in zip(groups, allocations):
            seeds = group["seeds"]
            quotient, remainder = divmod(group_mass, len(seeds))
            for index, seed in enumerate(seeds):
                weight = quotient + (index < remainder)
                if weight:
                    entries.append({"seed": seed, "weight": weight, "cycleAwardTenths": value})
    return entries


def metrics(mass):
    total = sum(mass.values())
    mean = Fraction(sum(value * weight for value, weight in mass.items()), total * 10)
    second = Fraction(sum(value * value * weight for value, weight in mass.items()), total * 100)
    variance = second - mean * mean
    return {"totalWeight": total, "meanExact": str(mean), "secondMomentExact": str(second),
            "varianceExact": str(variance), "standardDeviation": float(variance) ** .5,
            "positiveWeight": sum(weight for value, weight in mass.items() if value > 0),
            "profitWeight": sum(weight for value, weight in mass.items() if value > 10),
            "capWeight": mass.get(150000, 0),
            "tailWeights": {str(boundary / 10): sum(weight for value, weight in mass.items() if value >= boundary)
                            for boundary in BOUNDARIES[2:-1]}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", required=True, type=Path)
    parser.add_argument("--reference", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--seconds", type=int, default=120)
    args = parser.parse_args()
    if args.out.exists():
        raise FileExistsError("Preserve calibration evidence; choose a new output path.")
    envelope = json.loads(args.corpus.read_text(encoding="utf-8-sig"))
    corpus = envelope.get("result", envelope)
    reference = reference_mass(args.reference)
    weights, solution = solve(reference, {bucket["cycleAwardTenths"] for bucket in corpus["buckets"]}, args.seconds)
    expected, actual = metrics(reference), metrics(weights)
    if actual != expected:
        raise AssertionError({"expected": expected, "actual": actual})
    entries = distribute(corpus["buckets"], weights)
    materialized = defaultdict(int)
    for entry in entries:
        materialized[entry["cycleAwardTenths"]] += entry["weight"]
    if metrics(materialized) != expected or len({entry["seed"] for entry in entries}) != len(entries):
        raise AssertionError("Leaf weights or seed identity changed during variant allocation.")
    canonical = "\n".join(f'{entry["seed"]}:{entry["weight"]}:{entry["cycleAwardTenths"]}' for entry in entries)
    canonical_digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    result = {"bookId": BOOK_ID, "sourceMathModelId": "cipher-protocol-math-v2",
              "randomAlgorithm": "pcg32-xsh-rr-fixed-stream-54-v1",
              "canonicalEntrySha256": canonical_digest,
              "calibration": {"method": "Exact integer complete-cycle moments and payout-band masses",
                              "corpusSha256": digest(args.corpus), "referenceMassSha256": digest(args.reference),
                              "reference": "https://fair.engine.io/event/meta-gaming/agent-rage/18/base",
                              "metrics": actual, "solver": solution,
                              "limits": "Original native boards/events. Detailed reference gadget and bonus frequencies unknown; full payout CDF is not claimed identical."},
              "entries": entries}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.out), "sha256": digest(args.out),
                      "canonicalEntrySha256": canonical_digest, "entries": len(entries),
                      "metrics": actual, "solver": solution}, indent=2))


if __name__ == "__main__":
    main()
