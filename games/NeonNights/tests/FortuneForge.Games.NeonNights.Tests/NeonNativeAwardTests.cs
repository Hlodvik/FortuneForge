using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.NeonNights.Tests;

public sealed class NeonNativeAwardTests
{
    [Theory]
    [InlineData(false, 20)]
    [InlineData(true, 35)]
    public void CurrentNativeStopsProduceOneFullBoardJackpotInsteadOfOverlappingPatterns(bool car, int cells)
    {
        var engine = new NeonNightsEngine(new UnusedRandom());
        var result = engine.GenerateNativeForMath(300, "native-jackpot-contract",
            car ? NeonArcadeBonus.PaidCarFeatureMode : null, car, false, 1, 12, 73,
            [0, 0, 0, 0, 0]);

        Assert.All(result.Reels.SelectMany(reel => reel), symbol => Assert.Equal("BANANA", symbol));
        Assert.Equal(4_500_000, result.Payout.TotalPoints);
        Assert.Equal(result.Payout.TotalPoints, result.BananaBonusPoints);
        var line = Assert.Single(result.Payout.Paylines);
        var paid = Assert.Single(line.Matches);
        Assert.Equal(900, line.PaylineId);
        Assert.Equal(15_000, paid.Multiplier);
        Assert.Equal("BANANA", paid.Match.SymbolId);
        Assert.Equal(cells, paid.Match.MatchLength);
        Assert.Equal(cells, paid.Match.Positions.Count);
        Assert.Equal(cells, paid.Match.Positions.Distinct().Count());
        Assert.Empty(paid.Match.WildPositions);
        Assert.Equal(result.Payout.TotalPoints, paid.AmountPoints);
        Assert.False(result.FiveMatchPityTriggered);
        Assert.Null(result.EngineAudit.BaseGame.Math.FiveMatchPityMissLimit);

        var historical = NeonNightsEngine.CalculatePayout(new(0, []), result.Reels, 300, car,
            NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion);
        Assert.Equal((car ? 912 : 408) * 300L, historical.Payout.TotalPoints);
        Assert.DoesNotContain(historical.Payout.Paylines, award => award.PaylineId == 900);

        // Authoring can exercise the real kernel, but an unselected native board
        // is insufficient evidence for a paid round under the current rules.
        Assert.Null(result.EngineAudit.OutcomeBook);
        Assert.Equal("slot-native-book-mismatch",
            Assert.Single(NeonOutcomeReplay.Check(result, result.Payout)).Code);
    }

    [Fact]
    public void CurrentBonusRoundingUsesTenthBetStepsWhileHistoricalCentsRemainFrozen()
    {
        PaylinePayout line = new(1, 50,
            [new(new(1, "2", 3, [new(0, 0), new(1, 0), new(2, 0)], []), 1, 50)]);
        IReadOnlyList<IReadOnlyList<string>> board =
        [
            ["FREE", "6", "6", "6"], ["6", "6", "6", "6"], ["6", "6", "6", "6"],
            ["6", "6", "6", "6"], ["6", "6", "6", "6"]
        ];
        var current = NeonNightsEngine.CalculatePayout(new(50, [line]), board, 300, false,
            NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Equal(90, current.Payout.TotalPoints);
        Assert.Equal(60, current.Bonus.Evidence.UnboostedPaylinePoints);
        Assert.Equal(30, current.Bonus.Evidence.PaylineBoostPoints);
        Assert.Equal(90, current.Payout.Paylines.Sum(paid => paid.AmountPoints));
        Assert.Equal(90, current.Payout.Paylines.SelectMany(paid => paid.Matches).Sum(paid => paid.AmountPoints));

        foreach (var version in new[] { NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion,
                     NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion })
        {
            var legacy = NeonNightsEngine.CalculatePayout(new(50, [line]), board, 300, false, version);
            Assert.Equal(63, legacy.Payout.TotalPoints);
            Assert.Equal(50, legacy.Bonus.Evidence.UnboostedPaylinePoints);
            Assert.Equal(13, legacy.Bonus.Evidence.PaylineBoostPoints);
        }
    }

    [Fact]
    public void RoundedDiscoStepReconcilesItsMultipleGroupsWithoutChangingCellsOrMultiplier()
    {
        var first = new GridPosition[] { new(0, 0), new(0, 1), new(1, 0), new(1, 1) };
        var second = new GridPosition[] { new(3, 2), new(3, 3), new(4, 2), new(4, 3) };
        PaylinePayout Group(int id, GridPosition[] cells) =>
            new(id, 137, [new(new(id, "2", 4, cells, []), 137, 137)]);
        var groups = new SpinPayout(274, [Group(1001, first), Group(1002, second)]);
        var rounded = NeonNativeAwards.Quantize(groups, 100);
        Assert.Equal(270, rounded.TotalPoints);
        Assert.Equal(new long[] { 135, 135 }, rounded.Paylines.Select(line => line.AmountPoints));
        Assert.Equal(rounded.TotalPoints, rounded.Paylines.SelectMany(line => line.Matches).Sum(match => match.AmountPoints));
        Assert.Equal(first, rounded.Paylines[0].Matches[0].Match.Positions);
        Assert.Equal(second, rounded.Paylines[1].Matches[0].Match.Positions);
        Assert.All(rounded.Paylines, line => Assert.Equal(137, line.Matches[0].Multiplier));
        Assert.Equal(274, groups.TotalPoints);
    }

    private sealed class UnusedRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new InvalidOperationException("Native fixtures use their isolated authoring draws.");
    }
}
