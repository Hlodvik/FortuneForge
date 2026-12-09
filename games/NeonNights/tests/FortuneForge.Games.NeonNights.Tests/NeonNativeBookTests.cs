using System.Text.Json;
using System.Text.Json.Nodes;
using FortuneForge.Games.Slots;
using Xunit;
using Xunit.Abstractions;

namespace FortuneForge.Games.NeonNights.Tests;

public sealed class NeonNativeBookTests(ITestOutputHelper output)
{
    private static IEnumerable<long> LegalWagers => Enumerable.Range(1, 200).Select(step => step * 50L);

    [Fact]
    public void MultipleClusterAndWildDiscoPathsKeepTheirReturnsAcrossEveryLegalWager()
    {
        var engine = new NeonNightsEngine(new UnusedRandom());
        // Located with a bounded scan of genuine native initial stops/refills.
        // Locking the seeds makes changes to their geometry visible in review.
        const uint roundingSeed = 131, wildSeed = 2;
        Assert.Contains(Native(engine, 100, roundingSeed, disco: true).NeonDiscoCascade!.Steps,
            step => IndividuallyRoundedGroupsChangeReturn(step.Payout));
        Assert.Contains(Native(engine, 100, wildSeed, disco: true).NeonDiscoCascade!.Steps
            .SelectMany(step => step.Payout.Paylines).SelectMany(line => line.Matches),
            match => match.Match.WildPositions.Count > 0);
        output.WriteLine($"Native Disco regression seeds: aggregate rounding {roundingSeed}; WILD {wildSeed}.");

        foreach (var (seed, multiplier, remaining) in new[]
                 { (roundingSeed, 1, 12), (wildSeed, 1, 12), (wildSeed, 3, 7), (roundingSeed, 5, 1) })
        {
            var baseline = Native(engine, 100, seed, disco: true, multiplier: multiplier, remaining: remaining);
            var expectedPath = DiscoPath(baseline);
            foreach (var wager in LegalWagers)
            {
                var actual = Native(engine, wager, seed, disco: true, multiplier: multiplier, remaining: remaining);
                Assert.Equal(baseline.Payout.TotalPoints / 100m, actual.Payout.TotalPoints / (decimal)wager);
                Assert.Equal(expectedPath, DiscoPath(actual));
                Assert.Equal(actual.Payout.TotalPoints, actual.NeonDiscoCascade!.Steps.Sum(step => step.Payout.TotalPoints));
                Assert.All(actual.NeonDiscoCascade.Steps, step => AssertReconciles(step.Payout));
                Assert.Equal(baseline.EngineAudit.NeonDiscoCascade!.DrawIndexes,
                    actual.EngineAudit.NeonDiscoCascade!.DrawIndexes);
            }
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void BaseAndCarNativeLayoutsKeepTheirNormalizedAwardsAtEveryLegalWager(bool car)
    {
        var engine = new NeonNightsEngine(new UnusedRandom());
        var strips = car ? NeonArcadeSlotDefinitions.CreateCarReelSet() : NeonArcadeSlotDefinitions.CreateReelSet();
        var ordinary = strips.Reels.Select(strip => strip.IndexOf("3")).ToArray();
        var seven = ordinary.ToArray();
        seven[0] = 0;
        foreach (var (seed, stops) in new (uint Seed, IReadOnlyList<int>? Stops)[]
                 { (19, ordinary), (37, seven), (71, null), (193, null) })
        {
            var baseline = Native(engine, 100, seed, car: car, stops: stops);
            foreach (var wager in LegalWagers)
            {
                var actual = Native(engine, wager, seed, car: car, stops: stops);
                Assert.Equal(baseline.Payout.TotalPoints / 100m, actual.Payout.TotalPoints / (decimal)wager);
                Assert.Equal(baseline.BananaBonusPoints / 100m, actual.BananaBonusPoints / (decimal)wager);
                Assert.Equal(JsonSerializer.Serialize(baseline.Reels), JsonSerializer.Serialize(actual.Reels));
                Assert.Equal(PayoutGeometry(baseline.Payout), PayoutGeometry(actual.Payout));
                AssertReconciles(actual.Payout);
            }
        }
    }

    [Theory]
    [InlineData(false, 20)]
    [InlineData(true, 35)]
    public void NativeFullBoardJackpotReplacesEverySevenPattern(bool car, int positions)
    {
        var engine = new NeonNightsEngine(new UnusedRandom());
        foreach (var wager in LegalWagers)
        {
            var result = Native(engine, wager, 1, car: car, stops: [0, 0, 0, 0, 0]);
            Assert.All(result.Reels, reel => Assert.All(reel, symbol => Assert.Equal("BANANA", symbol)));
            Assert.Equal(15_000L * wager, result.Payout.TotalPoints);
            Assert.Equal(result.Payout.TotalPoints, result.BananaBonusPoints);
            var line = Assert.Single(result.Payout.Paylines);
            Assert.Equal(900, line.PaylineId);
            var match = Assert.Single(line.Matches);
            Assert.Equal(15_000, match.Multiplier);
            Assert.Equal(positions, match.Match.MatchLength);
            Assert.Equal(positions, match.Match.Positions.Count);
            Assert.Equal(positions, match.Match.Positions.Distinct().Count());
            AssertReconciles(result.Payout);
        }
    }

    [Theory]
    [InlineData("neon-arcade-special-plays-v19")]
    [InlineData("neon-arcade-special-plays-v8")]
    [InlineData("neon-arcade-special-plays-v999")]
    public void OldReplayVersionsCannotBecomeNewFeaturePins(string version)
    {
        Assert.Throws<InvalidOperationException>(() => NeonPlayPolicy.ResolveFeatureMathVersion(version));
        Assert.Throws<InvalidOperationException>(() => NeonDiscoRoundState.Read(
            field => field == "neonDiscoSpinsRemaining" ? 1 : null,
            field => field == "neonDiscoMathVersion" ? version : null));
        Assert.Throws<InvalidOperationException>(() => NeonCarRoundState.ReadGuard(
            field => field == "neonCarMathVersion" ? version : null, _ => 0));
        Assert.Equal(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion,
            NeonPlayPolicy.ResolveFeatureMathVersion(null));
    }

    [Fact]
    [Trait("Dependency", "QualifiedNativeBook")]
    public void PublicPaidTicketsReplayAndRejectChangedBookIdentityModeEntryOrStops()
    {
        foreach (var (car, disco, remaining, multiplier) in new[]
                 { (false, false, 12, 1), (true, false, 12, 1), (false, true, 12, 1), (false, true, 1, 5) })
        {
            var result = PublicTicket(car, disco, remaining, multiplier);
            Assert.Empty(NeonOutcomeReplay.Check(result, result.Payout));
            var book = Assert.IsType<NeonOutcomeBookEvidence>(result.EngineAudit.OutcomeBook);
            var invalid = new[]
            {
                book with { BookId = book.BookId + "-changed" },
                book with { Sha256 = new string('0', 64) },
                book with { Key = book.Key == "base" ? "car" : "base" },
                book with { EntryIndex = -1 }
            };
            foreach (var changed in invalid)
                AssertBookRejected(result with { EngineAudit = result.EngineAudit with { OutcomeBook = changed } });
            AssertBookRejected(result with { EngineAudit = result.EngineAudit with { OutcomeBook = null } });
            var stops = result.ReelStops.ToArray();
            stops[0] = (stops[0] + 1) % result.EngineAudit.ReelSet.Reels[0].Count;
            AssertBookRejected(result with { ReelStops = stops });
            if (disco && result.EngineAudit.NeonDiscoCascade!.DrawIndexes.Count > 0)
            {
                var draws = result.EngineAudit.NeonDiscoCascade.DrawIndexes.ToArray();
                draws[0] = (draws[0] + 1) % result.EngineAudit.ReelSet.Reels[0].Count;
                var changed = result with { EngineAudit = result.EngineAudit with
                {
                    NeonDiscoCascade = result.EngineAudit.NeonDiscoCascade with { DrawIndexes = draws }
                } };
                Assert.NotEmpty(NeonOutcomeReplay.Check(changed, changed.Payout));
            }
        }
    }

    [Fact]
    [Trait("Dependency", "QualifiedNativeBook")]
    public void ValidBookTicketCannotAuthorizeForgedCapturedRules()
    {
        foreach (var (car, disco) in new[] { (false, false), (true, false), (false, true) })
        {
            var result = PublicTicket(car, disco, 12, 1);
            var audit = result.EngineAudit;
            var hiddenStop = (result.ReelStops[0] + audit.EffectiveGame.Layout.VisibleRows + 1) % audit.ReelSet.Reels[0].Count;
            var forgedReels = Changed(audit.ReelSet, node =>
            {
                var strip = node["Reels"]![0]!;
                strip[hiddenStop] = strip[hiddenStop]!.GetValue<string>() == "2" ? "4" : "2";
            });
            AssertBookRejected(result with { EngineAudit = audit with { ReelSet = forgedReels } });
            var forgedPaytable = Changed(audit.Paytable, node =>
                node["Rules"]![0]!["Multiplier"] = node["Rules"]![0]!["Multiplier"]!.GetValue<long>() + 1);
            AssertBookRejected(result with { EngineAudit = audit with { Paytable = forgedPaytable } });
            var forgedGame = Changed(audit.BaseGame, node => node["Math"]!["PayoutMultiplier"] = 2m);
            AssertBookRejected(result with { EngineAudit = audit with { BaseGame = forgedGame } });
            var forgedSymbols = Changed(audit.SymbolSet, node => node["Symbols"]![0]!["Id"] = "FORGED");
            AssertBookRejected(result with { EngineAudit = audit with { SymbolSet = forgedSymbols } });
        }
    }

    private static NeonSpinOutcome Native(NeonNightsEngine engine, long wager, uint seed, bool car = false,
        bool disco = false, int multiplier = 1, int remaining = 12, IReadOnlyList<int>? stops = null)
    {
        var outcome = engine.GenerateNativeForMath(wager, "neon-native-regression",
            car ? NeonArcadeBonus.PaidCarFeatureMode : null, car, disco, multiplier, remaining, seed, stops);
        return outcome.NeonNitroWild?.RequiresChoice == true
            ? NeonNightsEngine.ResolveNitroChoiceForMath(outcome, 2) : outcome;
    }

    private static NeonSpinOutcome PublicTicket(bool car, bool disco, int remaining, int multiplier) =>
        new NeonNightsEngine(new FirstTicket()).Spin(100, "neon-book-security", false, 0,
            car ? NeonArcadeBonus.PaidCarFeatureMode : null, 0, car, disco, multiplier, remaining);

    private static bool IndividuallyRoundedGroupsChangeReturn(SpinPayout payout)
    {
        var groups = payout.Paylines.SelectMany(line => line.Matches).ToArray();
        if (groups.Length < 2) return false;
        var exact = groups.Sum(match => 50m * match.Multiplier * 0.01m);
        var separate = groups.Sum(match => Math.Round(50m * match.Multiplier * 0.01m, MidpointRounding.AwayFromZero));
        return Math.Round(exact / 5m, MidpointRounding.AwayFromZero) !=
            Math.Round(separate / 5m, MidpointRounding.AwayFromZero);
    }

    private static string DiscoPath(NeonSpinOutcome outcome) => JsonSerializer.Serialize(
        outcome.NeonDiscoCascade!.Steps.Select(step => new
        {
            step.Multiplier, step.Cleared, step.Reels, step.DropRows, Geometry = PayoutGeometry(step.Payout)
        }));

    private static string PayoutGeometry(SpinPayout payout) => JsonSerializer.Serialize(payout.Paylines.Select(line => new
    {
        line.PaylineId, Matches = line.Matches.Select(match => new
        {
            match.Multiplier, match.Match.SymbolId, match.Match.MatchLength, match.Match.Positions, match.Match.WildPositions
        })
    }));

    private static void AssertReconciles(SpinPayout payout)
    {
        Assert.Equal(payout.TotalPoints, payout.Paylines.Sum(line => line.AmountPoints));
        Assert.All(payout.Paylines, line => Assert.Equal(line.AmountPoints, line.Matches.Sum(match => match.AmountPoints)));
    }

    private static void AssertBookRejected(NeonSpinOutcome outcome) => Assert.Contains(
        NeonOutcomeReplay.Check(outcome, outcome.Payout), finding => finding.Code == "slot-native-book-mismatch");

    private static T Changed<T>(T value, Action<JsonNode> mutate)
    {
        var node = JsonSerializer.SerializeToNode(value)!;
        mutate(node);
        return node.Deserialize<T>()!;
    }

    private sealed class UnusedRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new InvalidOperationException("Authoring must use its explicit native seed.");
    }

    private sealed class FirstTicket : IGameRandomSource
    {
        public int Next(int maximumExclusive) => 0;
    }
}
