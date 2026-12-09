using System.Diagnostics;
using System.Numerics;
using System.Security.Cryptography;
using System.Text.Json;
using FortuneForge.Games.CipherProtocol;
using FortuneForge.Games.Slots;

// Automated analysis only. Outcome generation, feature progression and awards always use the production engine.
var options = Arguments.Parse(args);
if (options.Help) { Console.WriteLine(Arguments.Usage); return; }
var destination = Path.GetFullPath(options.Output ?? throw new ArgumentException("--out is required."));
if (File.Exists(destination)) throw new IOException($"Evidence already exists: {destination}");
var repository = FindRepository();
var watch = Stopwatch.StartNew();
var sourceHashes = CaptureSources(repository);
object report;
if (options.Generate) report = Generate();
else if (options.QualifyBook) report = QualifyBook();
else report = Audit();
Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
var document = JsonSerializer.SerializeToNode(report, jsonOptions)!.AsObject();
document["schemaVersion"] = 1;
document["generatedAtUtc"] = JsonSerializer.SerializeToNode(DateTimeOffset.UtcNow);
document["gameId"] = CipherProtocolDefinition.GameId;
document["currentMathModelId"] = CipherProtocolDefinition.MathModelId;
document["elapsedSeconds"] = watch.Elapsed.TotalSeconds;
document["sourceHashes"] = JsonSerializer.SerializeToNode(sourceHashes);
document["engineAssemblySha256"] = Hash(typeof(CipherProtocolEngine).Assembly.Location);
document["toolAssemblySha256"] = Hash(typeof(Arguments).Assembly.Location);
document["methodology"] = "Automated production-engine analysis. One wager per complete paid cycle; sum only incremental spin awards. No live accounts, wallet calls, interactive outcomes, payout scaling or alternative rules. Monte Carlo observations are not certified RTP.";
using (var file = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
    JsonSerializer.Serialize(file, document, jsonOptions);
Console.WriteLine($"Saved {destination}");

object Generate()
{
    var buckets = new Dictionary<(long Award, bool Bonus), Bucket>();
    long spins = 0, replayChecks = 0, bonusCycles = 0, capCycles = 0;
    var moments = new Observations();
    for (var offset = 0; offset < options.Cycles; offset++)
    {
        var seed = checked(options.Seed + (uint)offset);
        var cycle = PlayCycle(new CipherProtocolEngine(new CipherProtocolBookRandom(seed)), 100,
            new(0, CipherProtocolDefinition.PreviousMathModelId, null), offset % 1000 == 0);
        if (cycle.AwardCents % 10 != 0 || cycle.BaseAwardCents % 10 != 0)
            throw new InvalidOperationException("Native cycle is outside the 0.1-times payout lattice.");
        var award = cycle.AwardCents / 10;
        var key = (award, cycle.BonusSpins > 0);
        if (!buckets.TryGetValue(key, out var bucket)) buckets.Add(key, bucket = new(award, key.Item2));
        bucket.Occurrences++;
        var limit = award == 0 ? 32_768 : award <= 100 ? 1_024 : 64;
        if (bucket.Seeds.Count < limit) { bucket.Seeds.Add(seed); bucket.BonusSpinCounts.Add(cycle.BonusSpins); }
        foreach (var (kind, count) in cycle.GadgetActivations)
            bucket.GadgetActivations[kind] = bucket.GadgetActivations.GetValueOrDefault(kind) + count;
        spins += cycle.Spins; replayChecks += cycle.ReplayChecks;
        if (cycle.BonusSpins > 0) bonusCycles++;
        if (cycle.AwardCents == 100 * CipherProtocolDefinition.BonusWinCapMultiplier) capCycles++;
        moments.Add(cycle.AwardCents / 100d);
        Progress(offset + 1, options.Cycles, $"native seeds; buckets {buckets.Count:N0}; caps {capCycles:N0}");
    }
    return new
    {
        mode = "generate", sourceMathModelId = CipherProtocolDefinition.PreviousMathModelId,
        randomAlgorithm = "Production CipherProtocolBookRandom: PCG-XSH-RR32, stream54", wagerCents = 100,
        firstSeed = options.Seed, cyclesGenerated = options.Cycles, spins, replayChecks, bonusCycles, capCycles,
        retention = "First32768 zero variants,1024 variants for1..100 tenths,64 above100; separate bonus/nonbonus buckets. Aligned seeds/bonusSpinCounts arrays.",
        observations = moments.Report(),
        buckets = buckets.Values.OrderBy(bucket => bucket.CycleAwardTenths).ThenBy(bucket => bucket.HasBonus)
            .Select(bucket => new { cycleAwardTenths = bucket.CycleAwardTenths, hasBonus = bucket.HasBonus,
                occurrences = bucket.Occurrences, seeds = bucket.Seeds, bonusSpinCounts = bucket.BonusSpinCounts,
                gadgetActivations = bucket.GadgetActivations }).ToArray()
    };
}

object QualifyBook()
{
    if (!string.Equals(CipherProtocolDefinition.MathModelId, CipherProtocolDefinition.BookMathModelId, StringComparison.Ordinal))
        throw new InvalidOperationException("Exhaustive book qualification requires the current production model to be the book model.");
    var exact = ExactBook();
    var scenarios = new List<object>();
    foreach (var wager in options.Wagers ?? CipherProtocolDefinition.WagersCents.ToArray())
    {
        CipherProtocolDefinition.ValidateWager(wager);
        long spins = 0, replays = 0, weightedBonusSpins = 0, weightedBonusCycles = 0;
        var rangeStart = 0;
        for (var index = 0; index < CipherProtocolRoundBook.Entries.Length; index++)
        {
            var entry = CipherProtocolRoundBook.Entries[index];
            var random = new SelectionRandom(rangeStart, CipherProtocolRoundBook.TotalWeight);
            var cycle = PlayCycle(new CipherProtocolEngine(random), wager, CipherProtocolState.Initial, index % 1000 == 0);
            var expected = checked(entry.CycleAwardTenths * wager / 10);
            if (cycle.AwardCents != expected || random.Calls != 1)
                throw new InvalidOperationException($"Book entry {index}/seed {entry.Seed}, wager {wager}: expected {expected}, got {cycle.AwardCents}; selections {random.Calls}.");
            spins += cycle.Spins; replays += cycle.ReplayChecks;
            weightedBonusSpins = checked(weightedBonusSpins + (long)entry.Weight * cycle.BonusSpins);
            if (cycle.BonusSpins > 0) weightedBonusCycles += entry.Weight;
            rangeStart = checked(rangeStart + entry.Weight);
            Progress(index + 1, CipherProtocolRoundBook.Entries.Length, $"book entries at wager {wager}", 10_000);
        }
        if (rangeStart != CipherProtocolRoundBook.TotalWeight) throw new InvalidOperationException("Book total weight mismatch.");
        scenarios.Add(new { wagerCents = wager, entries = CipherProtocolRoundBook.Entries.Length,
            spins, replayChecks = replays, metadataAwardMismatches = 0, contractViolations = 0,
            weightedExpectedBonusSpins = weightedBonusSpins / (double)CipherProtocolRoundBook.TotalWeight,
            weightedBonusCycleProbability = Fraction.Make(weightedBonusCycles, CipherProtocolRoundBook.TotalWeight) });
    }
    return new { mode = "qualify-book", bookId = CipherProtocolRoundBook.BookId, exactBook = exact,
        qualificationScope = "Every entry regenerated by the actual current engine, completed through returned bonus state, at every listed wager. Controlled entry selection exists only in this automated tool. Exact moments are conditional on the shipped integer book weights; payout metadata is exhaustively checked, never used to alter an award.", scenarios };
}

object Audit()
{
    var results = new List<object>();
    var wagers = options.Wagers ?? [100L, 500L, 5000L];
    foreach (var (wager, scenario) in wagers.Select((wager, index) => (wager, index)))
    {
        CipherProtocolDefinition.ValidateWager(wager);
        var seed = checked(options.Seed + (uint)scenario);
        var engine = new CipherProtocolEngine(new CipherProtocolBookRandom(seed));
        var state = CipherProtocolState.Initial;
        var moments = new Observations();
        long spins = 0, replays = 0, bonusCycles = 0, bonusSpins = 0, caps = 0, awards = 0;
        var observedMass = new SortedDictionary<long, long>();
        for (var index = 0; index < options.Cycles; index++)
        {
            var cycle = PlayCycle(engine, wager, state, index % 1000 == 0);
            state = cycle.After; spins += cycle.Spins; replays += cycle.ReplayChecks;
            bonusSpins += cycle.BonusSpins; if (cycle.BonusSpins > 0) bonusCycles++;
            awards = checked(awards + cycle.AwardCents);
            if (cycle.AwardCents == wager * CipherProtocolDefinition.BonusWinCapMultiplier) caps++;
            var tenths = checked(cycle.AwardCents * 10 / wager);
            if (cycle.AwardCents * 10 % wager != 0) throw new InvalidOperationException("Cycle payout is outside the normalized tenths lattice.");
            observedMass[tenths] = observedMass.GetValueOrDefault(tenths) + 1;
            moments.Add(cycle.AwardCents / (double)wager);
            Progress(index + 1, options.Cycles, $"paid cycles at wager {wager}");
        }
        results.Add(new { wagerCents = wager, seed, cycles = options.Cycles, spins, replayChecks = replays,
            stakeCents = checked(wager * options.Cycles), awardCents = awards, bonusCycles, bonusSpins, capCycles = caps,
            observations = moments.Report(), referenceComparison = CompareReference(observedMass, options.Cycles) });
    }
    return new { mode = "audit", bookId = CipherProtocolRoundBook.BookId, exactBook = ExactBook(),
        uncertainty = "Seeded samples are regression measurements, not proof of an exact mean/variance or rare-tail certification. Exact book statistics and exhaustive qualification are separate evidence.", scenarios = results };
}

object ExactBook()
{
    var mass = new SortedDictionary<long, long>();
    foreach (var entry in CipherProtocolRoundBook.Entries)
    {
        if (entry.Seed == 0 || entry.Weight <= 0 || entry.CycleAwardTenths < 0 ||
            entry.CycleAwardTenths > CipherProtocolDefinition.BonusWinCapMultiplier * 10)
            throw new InvalidOperationException("Invalid authoritative book entry.");
        mass[entry.CycleAwardTenths] = checked(mass.GetValueOrDefault(entry.CycleAwardTenths) + entry.Weight);
    }
    var total = mass.Values.Sum();
    if (total != CipherProtocolRoundBook.TotalWeight || total <= 0) throw new InvalidOperationException("Invalid book weight total.");
    BigInteger first = 0, second = 0;
    foreach (var (award, weight) in mass) { first += (BigInteger)award * weight; second += (BigInteger)award * award * weight; }
    var mean = Fraction.Make(first, 10 * (BigInteger)total);
    var variance = Fraction.Make(second * total - first * first, 100 * (BigInteger)total * total);
    var hit = Fraction.Make(mass.Where(pair => pair.Key > 0).Sum(pair => pair.Value), total);
    var profit = Fraction.Make(mass.Where(pair => pair.Key > 10).Sum(pair => pair.Value), total);
    var cap = Fraction.Make(mass.GetValueOrDefault(CipherProtocolDefinition.BonusWinCapMultiplier * 10), total);
    var entries = CipherProtocolRoundBook.Entries;
    var maximumEntryWeight = entries.Max(entry => entry.Weight);
    var matches = mean.EqualsRatio(967, 1000) && variance.EqualsRatio(9_415_918_833, 25_000_000) && hit.EqualsRatio(1, 5);
    return new { entries = CipherProtocolRoundBook.Entries.Length, totalWeight = total, meanMultiplier = mean,
        varianceMultiplierSquared = variance, standardDeviationMultiplier = Math.Sqrt(variance.Value), positiveHit = hit,
        profitStrictlyAboveWager = profit, capProbability = cap,
        diversity = new { uniqueNativeSeeds = entries.Select(entry => entry.Seed).Distinct().Count(),
            zeroReturnEntries = entries.Count(entry => entry.CycleAwardTenths == 0),
            positiveReturnEntries = entries.Count(entry => entry.CycleAwardTenths > 0),
            maximumEntryWeight, maximumEntryProbability = Fraction.Make(maximumEntryWeight, total),
            scope = "Distinct native seeds, not a claim that all rendered boards are unique." },
        referenceTarget = new { rtp = "967/1000", variance = "9415918833/25000000", positiveHit = "1/5",
            origin = "https://fair.engine.io/event/meta-gaming/agent-rage/18/base" },
        matchesReferenceMeanVarianceHitExactly = matches, qualificationScope = "Equality of these three aggregate statistics does not prove equality of payout distributions, feature frequency or board behavior.",
        referenceComparison = CompareReference(mass, total) };
}

object? CompareReference(SortedDictionary<long, long> mass, long total)
{
    if (options.Reference is null) return null;
    var reference = new SortedDictionary<long, long>();
    foreach (var line in File.ReadLines(options.Reference).Skip(1).Where(line => !string.IsNullOrWhiteSpace(line)))
    {
        var fields = line.Split(',');
        if (fields.Length != 2 || !long.TryParse(fields[0], out var hundredths) || !long.TryParse(fields[1], out var weight) ||
            hundredths < 0 || hundredths % 10 != 0 || weight <= 0) throw new InvalidDataException("Invalid public payout-mass CSV.");
        reference[hundredths / 10] = checked(reference.GetValueOrDefault(hundredths / 10) + weight);
    }
    var referenceTotal = reference.Values.Sum();
    if (referenceTotal <= 0) throw new InvalidDataException("Empty reference mass.");
    double maximumCdfDistance = 0, totalVariation = 0;
    var distributionMatchesExactly = true;
    long ownCumulative = 0, referenceCumulative = 0;
    foreach (var award in mass.Keys.Union(reference.Keys).Order())
    {
        var own = mass.GetValueOrDefault(award); var other = reference.GetValueOrDefault(award);
        distributionMatchesExactly &= (BigInteger)own * referenceTotal == (BigInteger)other * total;
        ownCumulative += own; referenceCumulative += other;
        maximumCdfDistance = Math.Max(maximumCdfDistance, Math.Abs(ownCumulative / (double)total - referenceCumulative / (double)referenceTotal));
        totalVariation += Math.Abs(own / (double)total - other / (double)referenceTotal);
    }
    return new { referencePath = Path.GetFullPath(options.Reference), referenceSha256 = Hash(options.Reference),
        distributionMatchesExactly, maximumCdfDistance, totalVariationDistance = totalVariation / 2,
        tails = new[] { 1, 5, 15, 25, 50, 100, 500, 1000, 15000 }.Select(threshold => new { thresholdMultiplier = threshold,
            actualProbability = mass.Where(pair => pair.Key >= threshold * 10).Sum(pair => pair.Value) / (double)total,
            referenceProbability = reference.Where(pair => pair.Key >= threshold * 10).Sum(pair => pair.Value) / (double)referenceTotal }).ToArray() };
}

static Cycle PlayCycle(CipherProtocolEngine engine, long wager, CipherProtocolState start, bool replayBase)
{
    if (start.Bonus is not null) throw new InvalidOperationException("A paid cycle must start outside a bonus.");
    var state = start; long total = 0, baseAward = 0; var spins = 0; var replays = 0; var activations = new Dictionary<string, int>();
    do
    {
        var before = state;
        var id = new Guid(spins + 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1);
        var outcome = engine.Spin(wager, before, id);
        if (outcome.SpinId != id || outcome.GameId != CipherProtocolDefinition.GameId || outcome.MathModelId != before.MathModelId ||
            outcome.State.MathModelId != before.MathModelId || outcome.Receipt.MathModelId != before.MathModelId ||
            outcome.Receipt.PriorStateVersion != before.Version || outcome.State.Version != before.Version + 1 ||
            outcome.WagerCents != wager || outcome.IsBonusSpin != (before.Bonus is not null) || outcome.WinCents < 0 ||
            outcome.WinCents * 10 % wager != 0 ||
            outcome.WinningWays.Sum(win => win.AmountCents) != outcome.WinCents ||
            outcome.WinCents > wager * CipherProtocolDefinition.BonusWinCapMultiplier - (before.Bonus?.TotalWinCents ?? 0))
            throw new InvalidOperationException("Production outcome/version/ways/cap contract violation.");
        foreach (var win in outcome.WinningWays)
            if (win.AmountCents < 0 || win.Reels is < 3 or > 5 || win.Ways <= 0) throw new InvalidOperationException("Invalid credited way.");
        CipherProtocolEngine.ValidateState(outcome.State);
        if (outcome.Events.Length < 2 || outcome.Events[0].Type != "reels-settled") throw new InvalidOperationException("Missing settled event.");
        for (var index = 0; index < outcome.Events.Length; index++)
        {
            var current = outcome.Events[index];
            if (current.Sequence != index || index > 0 && !SameBoard(outcome.Events[index - 1].AfterBoard, current.BeforeBoard))
                throw new InvalidOperationException("Event sequence/snapshot continuity violation.");
            foreach (var p in current.Positions) if (p.Reel is < 0 or >= 5 || p.Row is < 0 or >= 4) throw new InvalidOperationException("Event position outside cabinet.");
        }
        if (!SameBoard(outcome.Events[^1].AfterBoard, outcome.Board)) throw new InvalidOperationException("Final event/board mismatch.");
        if (before.Bonus is not null || replayBase || outcome.Events.Any(item => item.Type == "max-win"))
        {
            if (!CipherProtocolEngine.VerifyReplay(before, outcome)) throw new InvalidOperationException("Production receipt replay failed.");
            replays++;
        }
        foreach (var item in outcome.Events.Where(item => item.Type == "gadget-activated"))
            if (item.Gadget is { } gadget) activations[gadget] = activations.GetValueOrDefault(gadget) + 1;
        total = checked(total + outcome.WinCents); if (spins == 0) baseAward = outcome.WinCents;
        state = outcome.State; spins++;
        if (spins > CipherProtocolDefinition.MaximumBonusSpins + 1 || total > wager * CipherProtocolDefinition.BonusWinCapMultiplier)
            throw new InvalidOperationException("Complete paid-cycle cap/spin bound violated.");
    } while (state.Bonus is not null);
    return new(total, baseAward, spins, replays, state, activations);
}

static bool SameBoard(System.Collections.Immutable.ImmutableArray<System.Collections.Immutable.ImmutableArray<string>> left,
    System.Collections.Immutable.ImmutableArray<System.Collections.Immutable.ImmutableArray<string>> right) =>
    left.Length == right.Length && left.Select((reel, index) => reel.SequenceEqual(right[index])).All(value => value);
void Progress(int done, int total, string label, int stride = 50_000) { if (done % stride == 0 || done == total) Console.WriteLine($"{done:N0}/{total:N0} {label}; elapsed {watch.Elapsed.TotalSeconds:F1}s"); }
static string Hash(string path) => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path)));
static string FindRepository()
{
    for (var directory = new DirectoryInfo(Directory.GetCurrentDirectory()); directory is not null; directory = directory.Parent)
        if (Directory.Exists(Path.Combine(directory.FullName, "games", "CipherProtocol"))) return directory.FullName;
    throw new DirectoryNotFoundException("Run inside the Fortune Forge checkout.");
}
static Dictionary<string, string> CaptureSources(string root) => Directory.EnumerateFiles(
    Path.Combine(root, "games/CipherProtocol/src/FortuneForge.Games.CipherProtocol"), "*", SearchOption.AllDirectories)
    .Where(path => Path.GetExtension(path) is ".cs" or ".json" or ".csproj")
    .Where(path => !path.Contains(Path.DirectorySeparatorChar + "obj" + Path.DirectorySeparatorChar) && !path.Contains(Path.DirectorySeparatorChar + "bin" + Path.DirectorySeparatorChar))
    .Order(StringComparer.Ordinal).ToDictionary(path => Path.GetRelativePath(root, path).Replace('\\', '/'), Hash);
sealed record Cycle(long AwardCents, long BaseAwardCents, int Spins, int ReplayChecks, CipherProtocolState After, Dictionary<string, int> GadgetActivations)
{ public int BonusSpins => Spins - 1; }
sealed class Bucket(long award, bool hasBonus)
{
    public long CycleAwardTenths { get; } = award;
    public bool HasBonus { get; } = hasBonus;
    public long Occurrences { get; set; }
    public List<uint> Seeds { get; } = [];
    public List<int> BonusSpinCounts { get; } = [];
    public Dictionary<string, long> GadgetActivations { get; } = [];
}
sealed class SelectionRandom(int selection, int totalWeight) : IGameRandomSource
{
    public int Calls { get; private set; }
    public int Next(int maximumExclusive)
    {
        if (++Calls != 1 || maximumExclusive != totalWeight || selection < 0 || selection >= totalWeight)
            throw new InvalidOperationException("Unexpected RNG call outside the automated book-entry selection.");
        return selection;
    }
}
sealed class Observations
{
    private long count, hits; private double mean, squares;
    public void Add(double value) { count++; if (value > 0) hits++; var delta = value - mean; mean += delta / count; squares += delta * (value - mean); }
    public object Report()
    {
        var variance = count > 1 ? squares / (count - 1) : 0; var standardError = Math.Sqrt(variance / Math.Max(1, count));
        return new { count, meanMultiplier = mean, varianceMultiplierSquared = variance, standardDeviationMultiplier = Math.Sqrt(variance),
            positiveHitRate = hits / (double)Math.Max(1, count), meanDifferenceFromReference = mean - .967,
            varianceDifferenceFromReference = variance - 376.63675332,
            nominal95MonteCarloMeanInterval = new { low = mean - 1.96 * standardError, high = mean + 1.96 * standardError } };
    }
}
sealed record Fraction(string Numerator, string Denominator, double Value)
{
    public static Fraction Make(BigInteger numerator, BigInteger denominator)
    { var gcd = BigInteger.GreatestCommonDivisor(numerator, denominator); numerator /= gcd; denominator /= gcd; return new(numerator.ToString(), denominator.ToString(), (double)numerator / (double)denominator); }
    public bool EqualsRatio(long numerator, long denominator) => BigInteger.Parse(Numerator) * denominator == BigInteger.Parse(Denominator) * numerator;
}
sealed record Arguments(bool Generate, bool QualifyBook, bool Help, int Cycles, uint Seed, long[]? Wagers, string? Output, string? Reference)
{
    public const string Usage = "dotnet run --project tools/FortuneForge.CipherProtocolMath -- [--generate|--qualify-book|--audit] --cycles N --seed UINT [--wager CENTS|--wagers 100,200,500,1000,2000,5000] --out PATH [--reference payout-mass.csv]";
    public static Arguments Parse(string[] args)
    {
        var values = new Dictionary<string, string>(); var flags = new HashSet<string>();
        for (var index = 0; index < args.Length; index++)
        {
            var part = args[index].Split('=', 2); var key = part[0];
            if (key is "--generate" or "--qualify-book" or "--audit" or "--help") { if (!flags.Add(key)) throw new ArgumentException("Duplicate mode/flag."); continue; }
            if (key is not ("--cycles" or "--seed" or "--wager" or "--wagers" or "--out" or "--reference")) throw new ArgumentException($"Unknown option {key}.");
            var value = part.Length == 2 ? part[1] : ++index < args.Length ? args[index] : throw new ArgumentException($"Missing value for {key}.");
            if (!values.TryAdd(key, value)) throw new ArgumentException($"Duplicate option {key}.");
        }
        if (flags.Count(flag => flag != "--help") > 1) throw new ArgumentException("Choose one mode.");
        var cycles = int.Parse(values.GetValueOrDefault("--cycles", "100000"));
        var seed = uint.Parse(values.GetValueOrDefault("--seed", flags.Contains("--generate") ? "1" : "20261208"));
        if (cycles < 1 || seed == 0 || (ulong)seed + (ulong)cycles - 1 > uint.MaxValue) throw new ArgumentOutOfRangeException(nameof(args));
        if (values.ContainsKey("--wager") && values.ContainsKey("--wagers")) throw new ArgumentException("Use --wager or --wagers, not both.");
        var wagerText = values.TryGetValue("--wagers", out var multiple) ? multiple : values.TryGetValue("--wager", out var single) ? single : null;
        var wagers = wagerText?.Split(',').Select(long.Parse).ToArray();
        if (wagers is { Length: 0 }) throw new ArgumentException("Empty wager list.");
        return new(flags.Contains("--generate"), flags.Contains("--qualify-book"), flags.Contains("--help"), cycles, seed, wagers, values.GetValueOrDefault("--out"), values.GetValueOrDefault("--reference"));
    }
}
