using System.Security.Cryptography;
using System.Text.Json;
using FortuneForge.Games.NeonNights;
using FortuneForge.Games.Slots;

namespace FortuneForge.NeonMath;

// Recompute authored native outcomes and exact refill distributions. A fitted
// probability table is never accepted as evidence that its payouts can execute.
internal static class NativeBookVerification
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private sealed record Entry(uint Seed, int[] Stops, int Weight);
    private sealed record BookArtifact(string BookId, Dictionary<string, Entry[]> Books);
    private sealed record PolicyEntry(uint Seed, int[] Stops, int Reel);
    private sealed record PolicyArtifact(string Policy, int WagerPoints, PolicyEntry[] Entries);

    internal static int Run(string[] args)
    {
        var options = args.Select(argument => argument.Split('=', 2))
            .ToDictionary(parts => parts[0], parts => parts.Length == 2 ? parts[1] : "true", StringComparer.Ordinal);
        if (!options.TryGetValue("--book", out var path))
            throw new ArgumentException("verify-native requires --book; --candidates optionally cross-checks the authoring records.");
        var bytes = File.ReadAllBytes(path);
        var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        var book = JsonSerializer.Deserialize<BookArtifact>(bytes, Json) ?? throw new InvalidOperationException("Missing native book.");
        var keys = BookKey.All.ToDictionary(key => key.Name, StringComparer.Ordinal);
        if (book.Books.Count != keys.Count || keys.Keys.Any(key => !book.Books.ContainsKey(key)))
            throw new InvalidOperationException("Every paid state needs its own native book.");
        var expected = new Dictionary<string, BookCandidate>(StringComparer.Ordinal);
        foreach (var input in (options.GetValueOrDefault("--candidates") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries))
        foreach (var line in File.ReadLines(input))
        {
            var candidate = JsonSerializer.Deserialize<BookCandidate>(line, Json)
                ?? throw new InvalidOperationException("Invalid native authoring candidate.");
            expected.TryAdd(Identity(keys[candidate.Book], candidate.Seed, candidate.Stops), candidate);
        }
        var sampler = new NativeCandidateSampler(20261208);
        var evaluated = new Dictionary<string, BookCandidate>(StringComparer.Ordinal);
        var weighted = new List<NativeWeightedCandidate>();
        long entries = 0;
        var auditedNitroChoices = 0;
        foreach (var (name, rows) in book.Books)
        {
            var key = keys[name];
            var total = 0;
            foreach (var row in rows)
            {
                if (row.Weight <= 0 || row.Seed == 0 || row.Stops.Length != 5)
                    throw new InvalidOperationException("Invalid weighted native row.");
                total = checked(total + row.Weight);
                var identity = Identity(key, row.Seed, row.Stops);
                var hasExpected = expected.TryGetValue(identity, out var authored);
                if (expected.Count > 0 && !hasExpected)
                    throw new InvalidOperationException($"Unverified native row in {name}: {identity}");
                if (!evaluated.TryGetValue(identity, out var actual))
                {
                    var evaluationKey = key.IsDisco
                        ? new BookKey($"disco-12-{key.Multiplier}", Remaining: 12, Multiplier: key.Multiplier) : key;
                    actual = sampler.Evaluate(evaluationKey, row.Seed, row.Stops);
                    if (hasExpected && (actual.Fingerprint != authored!.Fingerprint || actual.CarAward != authored.CarAward ||
                        actual.DiscoAward != authored.DiscoAward || actual.RespinReel != authored.RespinReel ||
                        actual.NitroArmed != authored.NitroArmed || actual.NitroExpanded != authored.NitroExpanded ||
                        actual.NitroChoice != authored.NitroChoice || !actual.Payouts.SequenceEqual(authored.Payouts)))
                        throw new InvalidOperationException($"Native arithmetic or refill mass changed: {identity}");
                    if (actual.Payouts.Sum(mass => mass.Weight) is not (1 or 4096) ||
                        actual.Payouts.Any(mass => mass.Weight <= 0 || mass.PayoutHundredths is < 0 or > 1500000 || mass.PayoutHundredths % 10 != 0))
                        throw new InvalidOperationException("Invalid exact native payout distribution.");
                    if (actual.NitroChoice)
                    {
                        NativeChoiceAudit.AssertNoImprovingContinuation(sampler, actual);
                        auditedNitroChoices++;
                    }
                    evaluated.Add(identity, actual);
                }
                // Remaining=1 resets the carried tier; otherwise the same
                // initial-tier physics is reusable across stage-specific books.
                if (hasExpected && key.IsDisco && key.Remaining > 1 && keys[authored!.Book].Remaining > 1 &&
                    actual.NextMultiplier != authored.NextMultiplier)
                    throw new InvalidOperationException("The native Disco transition changed.");
                entries++;
            }
            if (total <= 0) throw new InvalidOperationException("An empty native distribution cannot admit a wager.");
            weighted.AddRange(rows.Select(row => new NativeWeightedCandidate(key,
                evaluated[Identity(key, row.Seed, row.Stops)], row.Weight, total)));
            Console.WriteLine($"Verified {name}: {rows.Length:N0} entries, {total:N0} tickets.");
        }
        var certificate = NativeProfileCertificate.Verify(weighted);
        object? simulation = null;
        var count = options.TryGetValue("--samples", out var sampleValue) ? int.Parse(sampleValue) : 0;
        if (count > 0)
        {
            if (!options.TryGetValue("--policy", out var policyPath)) throw new ArgumentException("--policy is required for paid-spin simulation.");
            using var embedded = typeof(NeonNightsEngine).Assembly.GetManifestResourceStream("NeonNights.NativeBook.v22.json")
                ?? throw new InvalidOperationException("Missing embedded native book.");
            using var content = new MemoryStream();
            embedded.CopyTo(content);
            if (!content.ToArray().SequenceEqual(bytes))
                throw new InvalidOperationException("Rebuild the game and verifier against this exact qualified book before simulation.");
            var policy = JsonSerializer.Deserialize<PolicyArtifact>(File.ReadAllBytes(policyPath), Json)
                ?? throw new InvalidOperationException("Missing maximum-EV policy.");
            if (policy.Policy != "maximum-exact-native-EV" || policy.WagerPoints != 100)
                throw new InvalidOperationException("The comparison policy has different semantics.");
            simulation = Simulate(book, policy, count,
                options.TryGetValue("--seed", out var seedValue) ? int.Parse(seedValue) : 20261208);
        }
        var result = new { bookId = book.BookId, sha256 = hash, entries, uniqueNativeVariants = evaluated.Count,
            certificate,
            exactCarRefillStopsPerReel = 4096, auditedNitroChoices, simulation,
            scope = "Native arithmetic, exact maximum-EV Car refill distributions, rounded paid-state profile gate, and optional production selector/replay execution." };
        var report = JsonSerializer.Serialize(result, new JsonSerializerOptions(Json) { WriteIndented = true });
        if (options.TryGetValue("--out", out var output))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!);
            File.WriteAllText(output, report);
        }
        var profile = JsonSerializer.SerializeToElement(certificate, Json).GetProperty("actual");
        Console.WriteLine($"Native profile qualified: RTP {profile.GetProperty("mean").GetDouble():P6}; " +
            $"SD {profile.GetProperty("standardDeviation").GetDouble():F6}x; {entries:N0} entries, " +
            $"{evaluated.Count:N0} native variants, {auditedNitroChoices:N0} Nitro choice continuations audited.");
        if (simulation is not null) Console.WriteLine(JsonSerializer.Serialize(simulation, Json));
        return 0;
    }

    private static object Simulate(BookArtifact book, PolicyArtifact policy, int count, int seed)
    {
        var random = new SeededRandom(seed);
        var engine = new NeonNightsEngine(new CachedDefinitions(), random);
        var respins = new NeonCarRespin(random);
        var choices = policy.Entries.ToDictionary(entry => SeedStops(entry.Seed, entry.Stops), entry => entry.Reel, StringComparer.Ordinal);
        NeonAwardedPlayState car = new(0, null, null);
        var disco = NeonDiscoRoundState.Inactive;
        var pity = 0;
        long paid = 0, payout = 0, hits = 0, profits = 0, baseSpins = 0, entries = 0, maximum = 0;
        var mean = 0d;
        var squareDeviations = 0d;
        for (var spin = 0; spin < count; spin++)
        {
            var isCar = car.Remaining > 0;
            var isDisco = !isCar && disco.SpinsRemaining > 0;
            var result = engine.Spin(100, "native-production-verification", false, 0,
                isCar ? car.FeatureMode : null, pity, isCar, isDisco,
                isDisco ? disco.Multiplier : NeonDiscoCascade.InitialMultiplier,
                isDisco ? disco.SpinsRemaining : 12);
            if (result.NeonNitroWild?.RequiresChoice == true)
                result = Enumerable.Range(0, result.Reels.Count).Select(reel => NeonNightsEngine.ResolveNitroChoice(result, reel))
                    .MaxBy(outcome => outcome.Payout.TotalPoints)!;
            if (NeonOutcomeReplay.Check(result, result.Payout).Count != 0)
                throw new InvalidOperationException("A production-paid outcome failed historical replay.");
            var returned = result.Payout.TotalPoints;
            var offer = NeonCarRespin.OfferReels(result);
            if (offer.Count > 0)
            {
                var evidence = result.EngineAudit.OutcomeBook!;
                var row = book.Books[evidence.Key][evidence.EntryIndex];
                if (!choices.TryGetValue(SeedStops(row.Seed, row.Stops), out var reel) || !offer.Contains(reel))
                    throw new InvalidOperationException("A losing Car entry lacks a verified legal maximum-EV choice.");
                var respin = respins.Resolve(result, reel);
                if (respin.NeonNitroWild?.RequiresChoice == true)
                    respin = Enumerable.Range(0, result.Reels.Count)
                        .Select(choice => NeonCarRespin.ResolveChoice(result, respin, choice))
                        .MaxBy(outcome => outcome.ImprovementPoints)!;
                if (NeonCarRespin.Check(result, respin).Count != 0)
                    throw new InvalidOperationException("A production Car respin failed replay.");
                returned = checked(returned + respin.ImprovementPoints);
            }
            if (!isCar && !isDisco)
            {
                baseSpins++;
                if (result.FreeSpinsAwarded > 0 || result.NeonArcade.Activators.Any(role => role.Kind == "disco-ball")) entries++;
            }
            car = NeonPlayPolicy.AdvanceAwardedPlays(car.Remaining - (isCar ? 1 : 0), isCar,
                car.FeatureMode, result.FreeSpinsAwarded, 100, result.NeonArcade,
                car.MathVersion, result.EngineAudit.EngineVersion);
            disco = disco.Settle(isDisco, 100, result.Payout.TotalPoints,
                result.NeonDiscoCascade, result.NeonArcade, result.EngineAudit.EngineVersion);
            pity = result.ConsecutiveFiveMisses;
            paid += 100;
            payout = checked(payout + returned);
            if (returned > 0) hits++;
            if (returned > 100) profits++;
            maximum = Math.Max(maximum, returned);
            var value = returned / 100d;
            var difference = value - mean;
            mean += difference / (spin + 1);
            squareDeviations += difference * (value - mean);
        }
        return new { chargedSpins = count, seed, rtp = payout / (double)paid,
            payingProbability = hits / (double)count, profitableProbability = profits / (double)count,
            observedStandardDeviation = Math.Sqrt(squareDeviations / Math.Max(1, count - 1)),
            maximumObservedReturn = maximum / 100d, baseSpins, baseEntries = entries,
            averageBaseSpinsPerEntry = entries == 0 ? (double?)null : baseSpins / (double)entries,
            policy = "Maximum exact native-EV Car respin, then maximum visible Nitro award; every special spin is charged.",
            scope = "Execution sample; exact weighted analysis qualifies the rare tail and reference profile." };
    }

    private static string Identity(BookKey key, uint seed, IReadOnlyList<int> stops) =>
        (key.IsDisco ? $"disco-{key.Multiplier}" : key.Name) + ":" + SeedStops(seed, stops);
    private static string SeedStops(uint seed, IReadOnlyList<int> stops) => seed + ":" + string.Join(',', stops);
    private sealed class SeededRandom(int seed) : IGameRandomSource
    {
        private readonly Random random = new(seed);
        public int Next(int maximumExclusive) => random.Next(maximumExclusive);
    }
    private sealed class CachedDefinitions : ISlotDefinitionSource
    {
        private readonly NeonDefinitionSource source = new();
        private readonly Dictionary<string, object?> values = new(StringComparer.Ordinal);
        private T? Get<T>(string id, Func<string, T?> create) where T : class
        {
            if (!values.TryGetValue(id, out var value)) values[id] = value = create(id);
            return (T?)value;
        }
        public GameDefinition? GetGame(string id) => Get(id, source.GetGame);
        public SymbolSetDefinition? GetSymbolSet(string id) => Get(id, source.GetSymbolSet);
        public ReelSetDefinition? GetReelSet(string id) => Get(id, source.GetReelSet);
        public PaytableDefinition? GetPaytable(string id) => Get(id, source.GetPaytable);
    }
}
