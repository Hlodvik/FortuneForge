using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FortuneForge.Games.NeonNights;
using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.NeonNights.Tests;

public sealed class NeonSpecialFrequencyTests
{
    [Fact]
    public void ArchivedVersion21SpecialWindowsAverageAboutThirtySpinsWithTwiceAsManyCarEntries()
    {
        var source = new NeonDefinitionSource(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion);
        var game = source.GetGame(NeonArcadeSlotDefinitions.GameId)!;
        var reels = source.GetReelSet(game.Math.ReelSetId)!;

        // Enumerate every circular visible window, then combine the independent
        // reel stops. This measures v21 natural entries before five-match pity
        // redraws, not v22's separately authored weighted outcome-book frequency.
        decimal Probability(params string[] symbols)
        {
            var misses = 1m;
            foreach (var strip in reels.Reels)
            {
                var hitWindows = Enumerable.Range(0, strip.Count).Count(stop =>
                    Enumerable.Range(0, game.Layout.VisibleRows).Any(row =>
                        symbols.Contains(strip[(stop + row) % strip.Count])));
                misses *= 1m - hitWindows / (decimal)strip.Count;
            }
            return 1m - misses;
        }

        var either = Probability("6", "POWER");
        var car = Probability("6");
        var disco = Probability("POWER");
        Assert.Equal("neon-arcade-reels-v5", reels.Id);
        Assert.InRange(1m / either, 29m, 31m);
        Assert.InRange(car / disco, 1.8m, 2.2m);
    }

    [Fact]
    public void FrequencyChangePreservesEveryLegacyBaseAndCarStop()
    {
        var source = new NeonDefinitionSource();
        var previous = source.GetReelSet(NeonArcadeSlotDefinitions.PreviousReelSetId)!;
        var car = source.GetReelSet(NeonArcadeSlotDefinitions.PreviousCarReelSetId)!;
        Assert.Equal("neon-arcade-reels-v4", previous.Id);
        Assert.Equal("neon-car-reels-v1", car.Id);

        // Golden hashes of the original v20 authoring permutation, including all
        // symbol positions. Counts alone would miss changes to adjacent windows.
        Assert.Equal("5B1AD27365240C767D4660F3578D292EDCF2BA0B3850DFBCD7D9F7A4F3F63DDE", Hash(previous));
        Assert.Equal("CB9E5800EE32DE977D385DF0CD4FF5FA949820F0761DF1CC23077772ADBB6CEB", Hash(car));
    }

    [Theory]
    [InlineData(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion, null, false, false)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion, "car-rows", true, false)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion, null, false, true)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, null, false, false)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, "car-rows", true, false)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, null, false, true)]
    public void HistoricalSnapshotsKeepTheirCapturedBaseCarAndDiscoRules(
        string engineVersion, string? featureMode, bool awardedPlay, bool disco)
    {
        var source = new NeonDefinitionSource(engineVersion);
        var baseReelSet = NeonArcadeSlotDefinitions.BaseReelSetIdForEngine(engineVersion);
        var reelSetId = disco ? NeonDiscoDefinitions.ReelSetId
            : awardedPlay ? NeonArcadeSlotDefinitions.PreviousCarReelSetId : baseReelSet;
        var strips = source.GetReelSet(reelSetId)!;
        var stops = strips.Reels.Select(strip => strip.IndexOf(disco ? "2" : "3")).ToArray();
        var result = new NeonNightsEngine(source, new StopsThenSeed(stops), engineVersion)
            .Spin(300, "captured-version20", false, 0, featureMode, 0, awardedPlay, disco);
        var restored = JsonSerializer.Deserialize<NeonSpinOutcome>(JsonSerializer.Serialize(result))!;

        Assert.Equal(engineVersion, restored.EngineAudit.EngineVersion);
        Assert.Equal(engineVersion == NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion ? 0.929m : 0.76m,
            restored.EngineAudit.BaseGame.Math.PayoutMultiplier);
        Assert.Equal(baseReelSet, restored.EngineAudit.BaseGame.Math.ReelSetId);
        Assert.Equal(12, restored.EngineAudit.BaseGame.Math.FiveMatchPityMissLimit);
        Assert.Null(restored.EngineAudit.OutcomeBook);
        Assert.Equal("neon-arcade-local-v6", restored.NeonArcade.ModelId);
        Assert.True(restored.Payout.TotalPoints > 0);
        Assert.Empty(NeonOutcomeReplay.Check(restored, restored.Payout));
        Assert.Contains(NeonOutcomeReplay.Check(restored,
            restored.Payout with { TotalPoints = restored.Payout.TotalPoints + 1 }),
            finding => finding.Code == "slot-settlement-mismatch");
        if (awardedPlay)
        {
            Assert.Equal(0.7m, restored.EngineAudit.EffectiveGame.Math.PayoutMultiplier);
            Assert.Equal(56, restored.EngineAudit.EffectiveGame.Paylines.Count);
            Assert.Equal(NeonArcadeSlotDefinitions.PreviousCarReelSetId, restored.ReelSetId);
        }
        if (disco)
        {
            Assert.Equal(0.01m, restored.EngineAudit.EffectiveGame.Math.PayoutMultiplier);
            Assert.NotNull(restored.NeonDiscoCascade);
        }
    }

    [Theory]
    [InlineData(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion)]
    [InlineData(NeonArcadeSlotDefinitions.EngineVersion)]
    public void CurrentAndVersion20RulesStillRejectFourSymbolRuns(string engineVersion)
    {
        var game = NeonArcadeSlotDefinitions.CreateGame(engineVersion);
        var symbols = NeonArcadeSlotDefinitions.CreateSymbolSet();
        var board = new[] { "2", "2", "2", "2", "FREE" }
            .Select(symbol => (IReadOnlyList<string>)new[] { symbol, "FREE", "FREE", "FREE" }).ToArray();
        var evaluator = new NeonCombinationEvaluator();
        Assert.All(evaluator.Evaluate(board, game, symbols, engineVersion), line => Assert.Empty(line.Candidates));

        // The fixture must exercise the historical difference, rather than a
        // board that would also fail to match under the older four-run rules.
        Assert.Contains(evaluator.Evaluate(board, game, symbols,
            NeonArcadeSlotDefinitions.PreviousCombinedRtpEngineVersion),
            line => line.Candidates.Any(candidate => candidate.Matches.Any(match => match.MatchLength == 4)));
    }

    private static string Hash(ReelSetDefinition reels)
    {
        var canonical = string.Join('\n', reels.Reels.Select(strip => string.Join(',', strip)));
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
    }

    private sealed class StopsThenSeed(int[] stops) : IGameRandomSource
    {
        private int index;
        private readonly Random random = new(73);
        public int Next(int maximumExclusive) => index < stops.Length ? stops[index++] : random.Next(maximumExclusive);
    }
}
