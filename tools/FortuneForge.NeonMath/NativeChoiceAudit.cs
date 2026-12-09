using System.Text.Json;

namespace FortuneForge.NeonMath;

internal static class NativeChoiceAudit
{
    private sealed record Entry(uint Seed, int[] Stops, int Weight);
    private sealed record Book(Dictionary<string, Entry[]> Books);

    private sealed record Comparison(IReadOnlyList<NativeChoiceReturn> Choices, long MaximumImmediate,
        NativeChoiceReturn Best, double AuthoredExpected);

    private static Comparison Compare(NativeCandidateSampler sampler, BookCandidate candidate, bool includeRefills = true)
    {
        var choices = sampler.EvaluateVisibleChoices(candidate.Seed, candidate.Stops, includeRefills);
        var expected = candidate.Payouts.Sum(mass => mass.PayoutHundredths * (double)mass.Weight) /
            candidate.Payouts.Sum(mass => mass.Weight);
        return new(choices, choices.Max(choice => choice.ImmediatePayout),
            choices.MaxBy(choice => choice.ExpectedPayout)!, expected);
    }

    internal static void AssertNoImprovingContinuation(NativeCandidateSampler sampler, BookCandidate candidate)
    {
        if (candidate.Book != "car" || !candidate.NitroChoice) return;
        if (sampler.EvaluateVisibleChoices(candidate.Seed, candidate.Stops, includeRefills: false)
            .All(choice => choice.ImmediatePayout > 0)) return;
        var comparison = Compare(sampler, candidate);
        if (comparison.Best.ExpectedPayout > comparison.AuthoredExpected + 1e-9)
            throw new InvalidOperationException($"Native Nitro choice has a better zero-to-refill continuation: " +
                $"seed {candidate.Seed}, fingerprint {candidate.Fingerprint}, " +
                $"authored {comparison.AuthoredExpected / 100:R}x, " +
                $"choice {comparison.Best.Reel} yields {comparison.Best.ExpectedPayout / 100:R}x.");
    }

    internal static int Run(string[] args)
    {
        var options = args.Select(argument => argument.Split('=', 2))
            .ToDictionary(parts => parts[0], parts => parts.Length == 2 ? parts[1] : "true", StringComparer.Ordinal);
        var supportOnly = options.ContainsKey("--support-only");
        var allCandidates = options.ContainsKey("--all-candidates");
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
        var book = JsonSerializer.Deserialize<Book>(File.ReadAllText(options["--book"]), json)!;
        var expected = new Dictionary<string, BookCandidate>(StringComparer.Ordinal);
        foreach (var input in options["--candidates"].Split(','))
        foreach (var line in File.ReadLines(input))
        {
            var candidate = JsonSerializer.Deserialize<BookCandidate>(line, json)!;
            if (candidate.Book == "car") expected[Identity(candidate.Seed, candidate.Stops)] = candidate;
        }
        var sampler = new NativeCandidateSampler(20261208);
        var total = book.Books["car"].Sum(entry => (long)entry.Weight);
        var findings = new List<object>();
        var weightedAdvantage = 0d;
        var counterexamples = 0;
        var selected = allCandidates ? expected.Values.Where(candidate => candidate.NitroChoice)
            .Select(candidate => new Entry(candidate.Seed, candidate.Stops.ToArray(), 1))
            : book.Books["car"].Where(entry => expected[Identity(entry.Seed, entry.Stops)].NitroChoice);
        foreach (var entry in selected)
        {
            var authored = expected[Identity(entry.Seed, entry.Stops)];
            var comparison = Compare(sampler, authored, includeRefills: !supportOnly);
            var rejectFromNativeSupport = supportOnly && comparison.Choices.Any(choice => choice.ImmediatePayout == 0);
            var advantage = Math.Max(0, comparison.Best.ExpectedPayout - comparison.AuthoredExpected) / 100;
            weightedAdvantage += entry.Weight / (double)total * advantage;
            if (advantage > 1e-12 || rejectFromNativeSupport) counterexamples++;
            findings.Add(new { entry.Seed, entry.Stops, entry.Weight, authored.Fingerprint,
                maximumImmediate = comparison.MaximumImmediate / 100d,
                authoredExpected = comparison.AuthoredExpected / 100,
                rejectFromNativeSupport,
                differentPositiveAwards = comparison.Choices.Select(choice => choice.ImmediatePayout).Distinct().Count() > 1,
                bestChoice = comparison.Best.Reel, expectedPaidReturn = comparison.Best.ExpectedPayout / 100,
                advantage, choices = comparison.Choices.Select(choice => new { choice.Reel,
                    immediate = choice.ImmediatePayout / 100d, continuationRespin = choice.RespinReel,
                    expected = choice.ExpectedPayout / 100 }) });
            if (!supportOnly) Console.WriteLine($"Choice continuation checked: seed {entry.Seed}; improvement {advantage:R}x.");
        }
        var occupancy = options.TryGetValue("--car-occupancy", out var value)
            ? double.Parse(value, System.Globalization.CultureInfo.InvariantCulture) : 1d;
        var report = new { counterexamples, conservativeSupportRule = supportOnly,
            scope = allCandidates ? "All input Car choice candidates" : "Selected weighted Car choice entries",
            conditionalCarWeightedRtpAdvantage = weightedAdvantage,
            allPaidWeightedRtpAdvantage = weightedAdvantage * occupancy, carOccupancy = occupancy, findings };
        var text = JsonSerializer.Serialize(report, json);
        if (options.TryGetValue("--out", out var output)) File.WriteAllText(output, text);
        if (supportOnly) Console.WriteLine(JsonSerializer.Serialize(new { inspected = findings.Count, rejected = counterexamples }));
        else Console.WriteLine(text);
        return 0;
    }

    private static string Identity(uint seed, IReadOnlyList<int> stops) => $"{seed}:{string.Join(',', stops)}";
}
