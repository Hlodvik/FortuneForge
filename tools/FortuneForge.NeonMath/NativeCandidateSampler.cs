using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FortuneForge.Games.NeonNights;
using FortuneForge.Games.Slots;

namespace FortuneForge.NeonMath;

// Authoring invokes the production native kernel. Only its sampling frequency is
// selected here; grids, cascades, awards and choices are always game-owned.
internal sealed class NativeCandidateSampler(int seed)
{
    private const long Wager = 100;
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private readonly Random seeds = new(seed);
    private readonly NeonNightsEngine engine = new(new CachedDefinitions(), new UnusedRandom());

    public int Sample(BookKey key, int count, int lossCount, int denseCount, int structuredCount, TextWriter writer)
    {
        var fingerprints = new HashSet<string>(StringComparer.Ordinal);
        var losses = new List<(uint Seed, NeonSpinOutcome Outcome, bool NitroChoice)>();
        var written = 0;
        void Consider(uint candidateSeed, IReadOnlyList<int>? stops)
        {
            var outcome = Generate(key, candidateSeed, stops);
            var nitroChoice = outcome.NeonNitroWild?.RequiresChoice == true;
            outcome = ResolveVisibleNitro(outcome);
            var car = outcome.FreeSpinsAwarded > 0;
            var disco = outcome.NeonArcade.Activators.Any(activator => activator.Kind == "disco-ball");
            if (car && disco || key.IsCar && disco) return;
            if (outcome.Payout.TotalPoints > 15000 * Wager) return;
            var fingerprint = Fingerprint(outcome);
            if (!fingerprints.Add(fingerprint)) return;
            if (key.IsCar && outcome.Payout.TotalPoints == 0)
            {
                if (losses.Count < lossCount) losses.Add((candidateSeed, outcome, nitroChoice));
                return;
            }
            Write(candidateSeed, outcome, fingerprint, null, [new(outcome.Payout.TotalPoints, 1)], nitroChoice);
        }
        void Write(uint candidateSeed, NeonSpinOutcome outcome, string fingerprint,
            int? respinReel, IReadOnlyList<PayMass> payouts, bool nitroChoice)
        {
            var candidate = Describe(key, candidateSeed, outcome, fingerprint, respinReel, payouts, nitroChoice);
            writer.WriteLine(JsonSerializer.Serialize(candidate, Json));
            written++;
        }

        // Dense native windows supply genuine rare 777 layouts without searching
        // billions of seeds. The kernel still validates every explicit strip stop.
        if (!key.IsDisco)
        {
            Consider(NextSeed(), [0, 0, 0, 0, 0]);
            for (var index = 0; index < denseCount; index++)
                Consider(NextSeed(), Enumerable.Range(0, 5).Select(_ => seeds.Next(8)).ToArray());
            if (structuredCount > 0)
            {
                var example = Generate(key, NextSeed(), null);
                var game = example.EngineAudit.EffectiveGame;
                var strips = example.EngineAudit.ReelSet.Reels
                    .Select(reel => NeonReelGenerator.GetPlayableStrip(game, reel)).ToArray();
                var symbols = game.Symbols.PaylineSymbolIds!;
                var families = symbols.Select(symbol => strips.Select(strip => Enumerable.Range(0, strip.Count)
                    .OrderByDescending(stop => Enumerable.Range(0, game.Layout.VisibleRows).Count(row =>
                        strip[(stop + row) % strip.Count] is var value && (value == symbol || value == game.Symbols.WildSymbolId)))
                    .Take(24).ToArray()).ToArray()).ToArray();
                for (var index = 0; index < structuredCount; index++)
                {
                    var family = families[index % families.Length];
                    var stops = Enumerable.Range(0, 5).Select(reel => seeds.Next(10) < 8
                        ? family[reel][seeds.Next(family[reel].Length)] : seeds.Next(strips[reel].Count)).ToArray();
                    if (index % 3 == 0) stops[seeds.Next(5)] = seeds.Next(game.Layout.VisibleRows - 2);
                    Consider(NextSeed(), stops);
                }
            }
        }
        var attempts = 0;
        while (written < count && attempts++ < count * 40)
            Consider(NextSeed(), null);
        if (written < count) throw new InvalidOperationException($"Insufficient distinct native outcomes for {key.Name}.");
        foreach (var loss in losses)
        {
            var (reel, payouts) = ExactBestRespin(loss.Outcome);
            Write(loss.Seed, loss.Outcome, Fingerprint(loss.Outcome), reel, payouts, loss.NitroChoice);
        }
        return written;
    }

    internal BookCandidate Evaluate(BookKey key, uint candidateSeed, IReadOnlyList<int> stops)
    {
        var native = Generate(key, candidateSeed, stops);
        var choice = native.NeonNitroWild?.RequiresChoice == true;
        var outcome = ResolveVisibleNitro(native);
        var fingerprint = Fingerprint(outcome);
        if (key.IsCar && outcome.Payout.TotalPoints == 0)
        {
            var (reel, payouts) = ExactBestRespin(outcome);
            return Describe(key, candidateSeed, outcome, fingerprint, reel, payouts, choice);
        }
        return Describe(key, candidateSeed, outcome, fingerprint, null, [new(outcome.Payout.TotalPoints, 1)], choice);
    }

    internal BookCandidate EnrichCar(BookCandidate candidate)
    {
        if (candidate.Book != "car") return candidate;
        var native = Generate(new BookKey("car", IsCar: true), candidate.Seed, candidate.Stops);
        var resolved = ResolveVisibleNitro(native);
        if (Fingerprint(resolved) != candidate.Fingerprint)
            throw new InvalidOperationException("Native feature enrichment changed an existing candidate outcome.");
        return candidate with
        {
            NitroArmed = resolved.NeonNitroWild is not null,
            NitroExpanded = resolved.NeonNitroWild?.ExpandedReel is not null,
            NitroChoice = native.NeonNitroWild?.RequiresChoice == true
        };
    }

    internal IReadOnlyList<NativeChoiceReturn> EvaluateVisibleChoices(uint candidateSeed, IReadOnlyList<int> stops,
        bool includeRefills = true)
    {
        var native = Generate(new BookKey("car", IsCar: true), candidateSeed, stops);
        if (native.NeonNitroWild?.RequiresChoice != true)
            throw new InvalidOperationException("The native entry does not offer a visible Nitro choice.");
        var choices = new List<NativeChoiceReturn>();
        for (var reel = 0; reel < native.Reels.Count; reel++)
        {
            var resolved = NeonNightsEngine.ResolveNitroChoiceForMath(native, reel);
            if (resolved.Payout.TotalPoints == 0 && includeRefills)
            {
                var (respin, payouts) = ExactBestRespin(resolved);
                choices.Add(new(reel, 0, respin, payouts));
            }
            else choices.Add(new(reel, resolved.Payout.TotalPoints, null, [new(resolved.Payout.TotalPoints, 1)]));
        }
        return choices;
    }

    private static BookCandidate Describe(BookKey key, uint candidateSeed, NeonSpinOutcome outcome,
        string fingerprint, int? respinReel, IReadOnlyList<PayMass> payouts, bool nitroChoice = false)
    {
        if (payouts.Any(mass => mass.PayoutHundredths % 10 != 0))
            throw new InvalidOperationException("The production native award is outside the tenth-bet lattice.");
        var nextMultiplier = key.IsDisco ? NeonPlayPolicy.NextDiscoMultiplier(key.Multiplier,
            key.Remaining - 1, outcome.NeonDiscoCascade, outcome.NeonArcade) : 1;
        return new BookCandidate(key.Name, candidateSeed, outcome.ReelStops, fingerprint,
            outcome.FreeSpinsAwarded > 0,
            outcome.NeonArcade.Activators.Any(activator => activator.Kind == "disco-ball"),
            nextMultiplier, respinReel, payouts, outcome.NeonNitroWild is not null,
            outcome.NeonNitroWild?.ExpandedReel is not null, nitroChoice);
    }

    private static NeonSpinOutcome ResolveVisibleNitro(NeonSpinOutcome outcome) =>
        outcome.NeonNitroWild?.RequiresChoice == true
            ? Enumerable.Range(0, outcome.Reels.Count)
                .Select(reel => NeonNightsEngine.ResolveNitroChoiceForMath(outcome, reel))
                .MaxBy(resolved => resolved.Payout.TotalPoints)!
            : outcome;

    private static (int Reel, IReadOnlyList<PayMass> Payouts) ExactBestRespin(NeonSpinOutcome original)
    {
        long bestTotal = -1;
        var bestReel = -1;
        IReadOnlyList<PayMass>? bestPayouts = null;
        foreach (var reel in NeonCarRespin.OfferReels(original))
        {
            var strip = NeonReelGenerator.GetPlayableStrip(original.EngineAudit.EffectiveGame,
                original.EngineAudit.ReelSet.Reels[reel]);
            if (strip.Count != 4096) throw new InvalidOperationException("Exact respin enumeration requires 4096 native stops.");
            var histogram = new Dictionary<long, int>();
            long total = 0;
            for (var stop = 0; stop < strip.Count; stop++)
            {
                var result = NeonCarRespin.ResolveAtStopForMath(original, reel, stop);
                if (result.NeonNitroWild?.RequiresChoice == true)
                    result = Enumerable.Range(0, original.Reels.Count)
                        .Select(choice => NeonCarRespin.ResolveAtStopForMath(original, reel, stop, choice))
                        .MaxBy(resolved => resolved.ImprovementPoints)!;
                var payout = checked(original.Payout.TotalPoints + result.ImprovementPoints);
                if (payout > 15000 * Wager) throw new InvalidOperationException("A native respin exceeds the target maximum.");
                histogram[payout] = histogram.GetValueOrDefault(payout) + 1;
                total = checked(total + payout);
            }
            if (total <= bestTotal) continue;
            bestTotal = total;
            bestReel = reel;
            bestPayouts = histogram.OrderBy(pair => pair.Key).Select(pair => new PayMass(pair.Key, pair.Value)).ToArray();
        }
        return bestPayouts is null ? (-1, [new(0, 1)]) : (bestReel, bestPayouts);
    }

    private uint NextSeed() => checked((uint)seeds.NextInt64(1, (long)uint.MaxValue + 1));

    private NeonSpinOutcome Generate(BookKey key, uint candidateSeed, IReadOnlyList<int>? stops) =>
        engine.GenerateNativeForMath(Wager, "neon-native-authoring", key.IsCar
            ? NeonArcadeBonus.PaidCarFeatureMode : null, key.IsCar, key.IsDisco,
            key.Multiplier, key.Remaining, candidateSeed, stops);

    private static string Fingerprint(NeonSpinOutcome outcome)
    {
        var material = JsonSerializer.Serialize(new { outcome.EngineAudit.RawGeneratedReels,
            outcome.Reels, outcome.Payout, outcome.NeonDiscoCascade, outcome.NeonArcade, outcome.FreeSpinsAwarded });
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(material))).ToLowerInvariant();
    }

    private sealed class UnusedRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new InvalidOperationException("Authoring must use the explicit native seed.");
    }

    private sealed class CachedDefinitions : ISlotDefinitionSource
    {
        private readonly NeonDefinitionSource source = new();
        private readonly Dictionary<string, GameDefinition?> games = new(StringComparer.Ordinal);
        private readonly Dictionary<string, SymbolSetDefinition?> symbols = new(StringComparer.Ordinal);
        private readonly Dictionary<string, ReelSetDefinition?> reels = new(StringComparer.Ordinal);
        private readonly Dictionary<string, PaytableDefinition?> paytables = new(StringComparer.Ordinal);
        public GameDefinition? GetGame(string id) => Find(games, id, source.GetGame);
        public SymbolSetDefinition? GetSymbolSet(string id) => Find(symbols, id, source.GetSymbolSet);
        public ReelSetDefinition? GetReelSet(string id) => Find(reels, id, source.GetReelSet);
        public PaytableDefinition? GetPaytable(string id) => Find(paytables, id, source.GetPaytable);
        private static T? Find<T>(Dictionary<string, T?> cache, string id, Func<string, T?> create) where T : class
        {
            if (!cache.TryGetValue(id, out var value)) cache.Add(id, value = create(id));
            return value;
        }
    }
}
