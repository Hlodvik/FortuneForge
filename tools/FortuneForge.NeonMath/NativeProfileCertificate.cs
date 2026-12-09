using FortuneForge.Games.NeonNights;

namespace FortuneForge.NeonMath;

internal sealed record NativeWeightedCandidate(BookKey Key, BookCandidate Native, int Weight, long Total);

// Certifies the rounded runtime tickets from regenerated native outcomes, rather
// than trusting an authoring report, optimizer state or an external reference file.
internal static class NativeProfileCertificate
{
    private const double BoundTolerance = 1e-5;
    private const double MaximumFingerprintShare = 1d / 64;
    private static readonly int[] Multipliers = [1, 2, 3, 5];

    internal static object Verify(IReadOnlyList<NativeWeightedCandidate> rows)
    {
        var target = NeonPayoutSchedule.ProfileTarget;
        var maximumReturn = target.GetProperty("maximumReturn").GetDouble();
        var quantumHundredths = NeonPayoutSchedule.ReturnQuantum * 100m;
        Require(quantumHundredths > 0 && quantumHundredths == decimal.Truncate(quantumHundredths),
            "The native return quantum must have integral hundredth-bet units.");
        var quantum = checked((long)quantumHundredths);
        var keys = BookKey.All.ToDictionary(key => key.Name, StringComparer.Ordinal);
        var grouped = rows.GroupBy(row => row.Key.Name).ToDictionary(group => group.Key,
            group => group.ToArray(), StringComparer.Ordinal);
        Require(grouped.Count == keys.Count && keys.Keys.All(grouped.ContainsKey),
            "Every runtime paid state must have exactly one nonempty book.");

        var books = new Dictionary<string, ConditionalBook>(StringComparer.Ordinal);
        foreach (var (name, entries) in grouped)
        {
            var key = keys[name];
            var total = entries[0].Total;
            Require(total is > 0 and <= int.MaxValue, $"Invalid ticket total for {name}.");
            var mass = new Dictionary<long, double>();
            var fingerprints = new Dictionary<string, long>(StringComparer.Ordinal);
            var transitions = new Dictionary<int, long>();
            long summed = 0, car = 0, disco = 0, loss = 0, armed = 0, expanded = 0, choice = 0;
            foreach (var row in entries)
            {
                Require(row.Key == key && row.Total == total && row.Weight > 0,
                    $"Inconsistent native ticket identity or weight in {name}.");
                var native = row.Native;
                Require(keys.TryGetValue(native.Book, out var nativeKey) && nativeKey.IsCar == key.IsCar &&
                    nativeKey.IsDisco == key.IsDisco && (!key.IsDisco || nativeKey.Multiplier == key.Multiplier),
                    $"The regenerated native outcome belongs to another mode: {name}.");
                Require(!(native.CarAward && native.DiscoAward) && !(key.IsCar && native.DiscoAward) &&
                    !(key.IsDisco && (native.CarAward || native.DiscoAward)),
                    $"Native activations violate the fitted paid-state process: {name}.");
                Require(native.Fingerprint.Length == 64, $"Missing regenerated native fingerprint in {name}.");
                var denominator = native.Payouts.Sum(value => (long)value.Weight);
                Require(denominator is 1 or 4096 && native.Payouts.All(value => value.Weight > 0 &&
                    value.PayoutHundredths >= 0 && value.PayoutHundredths <= maximumReturn * 100 &&
                    value.PayoutHundredths % quantum == 0), $"Invalid native payout mass in {name}.");
                Require(native.RespinReel is null ? denominator == 1 :
                    key.IsCar && native.RespinReel is >= 0 and < 5 && denominator == 4096,
                    $"A free-refill distribution must enumerate its legal Car reel in {name}.");

                summed = checked(summed + row.Weight);
                fingerprints[native.Fingerprint] = checked(fingerprints.GetValueOrDefault(native.Fingerprint) + row.Weight);
                if (native.CarAward) car += row.Weight;
                if (native.DiscoAward) disco += row.Weight;
                if (native.RespinReel is not null) loss += row.Weight;
                if (native.NitroArmed) armed += row.Weight;
                if (native.NitroExpanded) expanded += row.Weight;
                if (native.NitroChoice) choice += row.Weight;
                var next = key.IsDisco && key.Remaining == 1 ? 1 : native.NextMultiplier;
                Require(Multipliers.Contains(next), $"Invalid regenerated multiplier transition in {name}.");
                transitions[next] = checked(transitions.GetValueOrDefault(next) + row.Weight);
                foreach (var payout in native.Payouts)
                    Add(mass, payout.PayoutHundredths, row.Weight / (double)total * payout.Weight / denominator);
            }
            Require(summed == total, $"Rounded ticket weights do not conserve {name}.");
            Close(mass.Values.Sum(), 1, 1e-9, $"Conditional probability conservation for {name}");
            var concentration = fingerprints.Values.Max() / (double)total;
            Require(concentration <= MaximumFingerprintShare + 1e-9,
                $"A repeated native outcome exceeds the 1/64 concentration limit in {name}.");
            books[name] = new(key, total, entries.Length, mass, car / (double)total, disco / (double)total,
                loss / (double)total, armed / (double)total, expanded / (double)total, choice / (double)total,
                transitions.ToDictionary(pair => pair.Key, pair => pair.Value / (double)total), concentration);
        }

        var baseBook = books["base"];
        var carBook = books["car"];
        var entry = baseBook.Car + baseBook.Disco;
        Close(entry, target.GetProperty("baseEntryProbability").GetDouble(), 2e-8, "Combined base entry probability");
        Require(entry > 0, "The profile must contain both paid special-game entries.");
        Range(baseBook.Car / entry, .4, .7, "Car share of base special entries");
        Range(carBook.Car, .005, .03, "Car retrigger probability");
        var carGrant = NeonArcadeSlotDefinitions.SpecialPlaySpins;
        Require(carGrant * carBook.Car < 1, "The paid Car retrigger queue does not terminate in expectation.");
        var carPlaysPerEntry = carGrant / (1 - carGrant * carBook.Car);
        var visits = keys.Keys.ToDictionary(key => key, _ => 0d, StringComparer.Ordinal);
        visits["base"] = 1;
        visits["car"] = baseBook.Car * carPlaysPerEntry;
        visits[DiscoKey(NeonArcadeSlotDefinitions.DiscoPlaySpins, 1)] = baseBook.Disco;
        for (var remaining = NeonArcadeSlotDefinitions.DiscoPlaySpins; remaining > 1; remaining--)
        foreach (var multiplier in Multipliers)
        {
            var key = DiscoKey(remaining, multiplier);
            foreach (var (next, probability) in books[key].Transitions)
                visits[DiscoKey(remaining - 1, next)] += visits[key] * probability;
        }
        for (var remaining = 1; remaining <= NeonArcadeSlotDefinitions.DiscoPlaySpins; remaining++)
            Close(Multipliers.Sum(multiplier => visits[DiscoKey(remaining, multiplier)]), baseBook.Disco, 1e-10,
                $"Paid Disco stage {remaining} conservation");
        var discoVisits = keys.Values.Where(key => key.IsDisco).Sum(key => visits[key.Name]);
        Close(discoVisits, NeonArcadeSlotDefinitions.DiscoPlaySpins * baseBook.Disco, 1e-10,
            "Exactly twelve charged Disco plays per entry");
        var paidPerBase = visits.Values.Sum();
        Require(double.IsFinite(paidPerBase) && paidPerBase > 1, "Invalid stationary paid-state volume.");
        var occupancy = visits.ToDictionary(pair => pair.Key, pair => pair.Value / paidPerBase, StringComparer.Ordinal);
        Close(occupancy.Values.Sum(), 1, 1e-10, "All charged play occupancy conservation");
        var distribution = Mix(keys.Keys, books, occupancy);
        var actual = Metrics(distribution);
        Close(actual.Probability, 1, 1e-9, "Unconditional payout probability conservation");
        Close(actual.Mean, target.GetProperty("rtp").GetDouble(), 5e-6, "Rounded paid-spin RTP");
        Close(actual.StandardDeviation, Math.Sqrt(target.GetProperty("variance").GetDouble()), .001,
            "Rounded paid-spin standard deviation");
        Close(actual.PayingProbability, target.GetProperty("payingProbability").GetDouble(), 1e-6,
            "Rounded paid-spin paying probability");
        Close(actual.ProfitableProbability, target.GetProperty("profitableProbability").GetDouble(), 1e-6,
            "Rounded paid-spin profitable probability");
        Close(actual.ExactWagerProbability, target.GetProperty("exactWagerProbability").GetDouble(), 1e-6,
            "Rounded exact-wager probability");
        var jackpot = distribution.GetValueOrDefault(checked((long)(maximumReturn * 100)));
        var jackpotTarget = target.GetProperty("maximumProbability").GetDouble();
        Require(jackpotTarget > 0 && Math.Abs(jackpot / jackpotTarget - 1) <= .0033,
            "Rounded jackpot probability across all charged plays differs from its target.");
        Require(distribution.Where(pair => pair.Value > 0).Max(pair => pair.Key) / 100d == maximumReturn,
            "The native maximum does not equal the profile maximum.");

        var quantiles = new List<object>();
        foreach (var point in target.GetProperty("quantiles").EnumerateArray())
        {
            var probability = point.GetProperty("probability").GetDouble();
            var expected = point.GetProperty("return").GetDouble();
            Require(probability is > 0 and <= 1 && expected > 0, "Invalid target quantile contract.");
            var value = Quantile(distribution, probability);
            var relativeError = Math.Abs(value / expected - 1);
            Require(relativeError <= .05 + 1e-12, $"Rounded quantile {probability:R} exceeds its five-percent tolerance.");
            quantiles.Add(new { probability, actualReturn = value, targetReturn = expected, relativeError });
        }
        Require(quantiles.Count > 0, "The profile must specify its body and tail quantiles.");

        var modes = new Dictionary<string, object>(StringComparer.Ordinal);
        foreach (var family in new[] { "base", "car", "disco" })
        {
            var selected = keys.Values.Where(key => family == "disco" ? key.IsDisco : key.Name == family)
                .Select(key => key.Name).ToArray();
            var share = selected.Sum(key => occupancy[key]);
            Require(share > 0, $"The qualified {family} mode must be reachable.");
            var conditional = Mix(selected, books, occupancy).ToDictionary(pair => pair.Key, pair => pair.Value / share);
            var metrics = Metrics(conditional);
            if (family == "car")
            {
                Range(metrics.Mean, 1.3, 1.8, "Car mean return");
                Range(metrics.PayingProbability, .6, .8, "Car paying probability");
                Range(metrics.ProfitableProbability, .2, .5, "Car profitable probability");
            }
            if (family == "disco")
            {
                Range(metrics.Mean, 1.8, 3, "Disco mean return");
                Range(metrics.PayingProbability, .25, .55, "Disco paying probability");
            }
            modes[family] = new { occupancy = share, metrics };
        }
        Range(carBook.Loss, .2, 1, "Original losing Car screen probability");
        Range(carBook.Armed, .3, .7, "Car Nitro armed probability");
        Range(carBook.Expanded, .03, .15, "Car Nitro expanded probability");
        Range(carBook.Choice, .01, 1, "Car Nitro choice probability");

        return new
        {
            qualified = true,
            scope = "Rounded ticket stationary profile regenerated from the production native kernel; every special play is charged.",
            declaredPolicy = "Maximum VISIBLE Nitro payout, then maximum exact native-EV free Car refill; this is not a globally optimal-strategy claim.",
            returnUnit = "Payout per charged wager; a free Car refill is credited to its original paid spin.",
            actual, jackpotProbabilityAcrossAllPaidSpins = jackpot, target = target.Clone(), quantiles,
            paidPerBase, occupancy, modes, carPlaysPerEntry,
            discoPlaysPerEntry = discoVisits / baseBook.Disco,
            baseCarEntryProbability = baseBook.Car, baseDiscoEntryProbability = baseBook.Disco,
            combinedBaseEntryProbability = entry, baseSpinsPerEntry = 1 / entry,
            carRetriggerProbability = carBook.Car,
            carFeatures = new { originalLoss = carBook.Loss, armed = carBook.Armed, expanded = carBook.Expanded, choice = carBook.Choice },
            books = books.ToDictionary(pair => pair.Key,
                pair => new { pair.Value.Total, pair.Value.Entries, pair.Value.MaximumFingerprintShare }),
            unreachableBooks = occupancy.Where(pair => pair.Value == 0).Select(pair => pair.Key).ToArray(),
            numericalBoundTolerance = BoundTolerance
        };
    }

    private sealed record ConditionalBook(BookKey Key, long Total, int Entries, Dictionary<long, double> Mass,
        double Car, double Disco, double Loss, double Armed, double Expanded, double Choice,
        Dictionary<int, double> Transitions, double MaximumFingerprintShare);

    private sealed record ProfileMetrics(double Probability, double Mean, double SecondMoment, double Variance,
        double StandardDeviation, double PayingProbability, double ProfitableProbability, double ExactWagerProbability);

    private static ProfileMetrics Metrics(IReadOnlyDictionary<long, double> mass)
    {
        var mean = mass.Sum(pair => pair.Key / 100d * pair.Value);
        var second = mass.Sum(pair => Math.Pow(pair.Key / 100d, 2) * pair.Value);
        var variance = second - mean * mean;
        Require(variance >= -1e-10, "Invalid regenerated payout variance.");
        return new(mass.Values.Sum(), mean, second, Math.Max(0, variance), Math.Sqrt(Math.Max(0, variance)),
            mass.Where(pair => pair.Key > 0).Sum(pair => pair.Value),
            mass.Where(pair => pair.Key > 100).Sum(pair => pair.Value), mass.GetValueOrDefault(100));
    }

    private static Dictionary<long, double> Mix(IEnumerable<string> keys, IReadOnlyDictionary<string, ConditionalBook> books,
        IReadOnlyDictionary<string, double> occupancy)
    {
        var mass = new Dictionary<long, double>();
        foreach (var key in keys)
        foreach (var (value, probability) in books[key].Mass)
            Add(mass, value, occupancy[key] * probability);
        return mass;
    }

    private static double Quantile(IReadOnlyDictionary<long, double> mass, double probability)
    {
        var cumulative = 0d;
        foreach (var (value, p) in mass.OrderBy(pair => pair.Key))
        {
            cumulative += p;
            if (cumulative >= probability - 1e-12) return value / 100d;
        }
        throw new InvalidOperationException("The rounded payout distribution does not contain its requested quantile.");
    }

    private static string DiscoKey(int remaining, int multiplier) =>
        NeonOutcomeBookEvidence.KeyForState(false, true, remaining, multiplier);

    private static void Add(IDictionary<long, double> mass, long value, double probability) =>
        mass[value] = mass.TryGetValue(value, out var existing) ? existing + probability : probability;

    private static void Close(double actual, double expected, double tolerance, string name) =>
        Require(double.IsFinite(actual) && Math.Abs(actual - expected) <= tolerance,
            $"{name} failed: actual {actual:R}, target {expected:R}, tolerance {tolerance:R}.");

    private static void Range(double value, double minimum, double maximum, string name) =>
        Require(double.IsFinite(value) && value >= minimum - BoundTolerance && value <= maximum + BoundTolerance,
            $"{name} is outside [{minimum:R}, {maximum:R}]: {value:R}.");

    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }
}
