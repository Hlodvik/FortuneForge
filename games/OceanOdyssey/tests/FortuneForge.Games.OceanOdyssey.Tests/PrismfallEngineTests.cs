using System.Text.Json;
using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.OceanOdyssey.Tests;

public sealed class PrismfallEngineTests
{
    [Fact]
    public void ReplayContractBindsVersionOddsStripsAndRules()
    {
        Assert.Equal("09229605cf2acdc1cd3eba94d22fafae6f69096416eac7724fd71568ac9ddd83",
            PrismfallEngine.RulesSha256For("prismfall-v1"));
        Assert.Equal("477d44a8fad1bf893db0abbdead621f9738afea5b22a5fb74ea31ca2e2e0e7be",
            PrismfallEngine.RulesSha256For("prismfall-v2"));
        Assert.Equal("c886dbe974e7a20b53f599b4b5a3681bdbac4013f968e435633098d713ca3510",
            PrismfallEngine.RulesSha256For("prismfall-v3"));
        Assert.Equal("d7db471fe7f6e12ac2df0e291f34c7c3b04402b706d8194f2456f4ecaf35d68b",
            PrismfallEngine.RulesSha256);
        Assert.Equal(PrismfallEngine.RulesSha256, PrismfallEngine.RulesSha256For("prismfall-v4"));
        var rules = PrismfallEngine.Rules;
        Assert.Equal(14, rules.Lines.Length);
        Assert.Equal(14, rules.Lines.Select(line => string.Join(',', line)).Distinct().Count());
        var triples = rules.Lines[..7];
        Assert.Equal(7, triples.Select(line => string.Join(',', line[..3])).Distinct().Count());
        Assert.Equal(7, triples.Select(line => string.Join(',', line[2..])).Distinct().Count());
        Assert.Equal(new[] { 3, 3, 3, 3, 3, 3, 3, 5, 5, 5, 5, 5, 5, 5 }, rules.LineMatchCounts);
        Assert.Equal(new[] { 5, 10, 15, 20, 30, 35, 45, 50, 100, 150, 250, 500, 750, 950 }, rules.LineMultipliersTenths);
        Assert.NotNull(rules.SymbolPercents);
        Assert.Equal(new[] { "violet", "blue", "green", "gold", "orange", "crown", "supernova", "wild" }, rules.Symbols);
        Assert.Equal(new[] { 12, 20, 28, 40, 48, 60, 100 }, rules.Symbols[..^1].Select(id => rules.SymbolPercents[id]));
        Assert.All(rules.Lines, line =>
        {
            Assert.Equal(5, line.Length);
            Assert.All(line, row => Assert.InRange(row, 0, 2));
        });
        Assert.All(PrismfallMath.Current.Strips, strip =>
        {
            Assert.Equal(12, strip.Length);
            Assert.DoesNotContain(rules.Wild, strip);
            Assert.All(rules.SymbolPercents.Keys, symbol => Assert.Contains(symbol, strip));
        });
    }

    [Fact]
    public void CurrentGameStartsFeaturesAtExactlyEightPointFourPercentAndRetainsPriorRules()
    {
        var current = PrismfallMath.Current;
        var (success, total) = current.ExpansionOdds(0);
        Assert.Equal(total * 84, success * 1000);
        Assert.Equal(1m, current.Rules.PointValueInCents);
        var previous = PrismfallMath.ForVersion(PrismfallEngine.PreviousEngineVersion);
        Assert.Equal(25m, previous.Rules.PointValueInCents);
        Assert.Equal(current.ExpansionOdds(0), previous.ExpansionOdds(0));
        var original = PrismfallMath.ForVersion(PrismfallEngine.LegacyEngineVersion);
        for (var reel = 0; reel < previous.Strips.Length; reel++)
        for (var stop = 0; stop < previous.Strips[reel].Length; stop++)
        {
            var originalStop = stop < 16 ? stop : stop - 4;
            Assert.Equal(original.Window(reel, originalStop), previous.Window(reel, stop));
        }
    }

    [Fact]
    public void ReplayHonorsOriginalDrawsAndRejectsUnknownVersionsBeforeReadingDraws()
    {
        var draws = new ScriptedDraws(4000, 2, 10, 11, 15, 9);
        var original = new PrismfallEngine(draws).Replay(2, PrismfallEngine.LegacyEngineVersion);
        draws.AssertConsumed();
        Assert.Single(original.Steps);
        Assert.Equal(166, original.AwardPoints);

        // The same first draw starts a feature in v2. Stop 19 exists only on its center strip.
        int[] v2 = [4000, 0, 2, 10, 19, 15, 9, 1, 65535, 2, 19, 15, 9];
        var replay = new PrismfallEngine(new ScriptedDraws(v2)).Replay(2, PrismfallEngine.PreviousEngineVersion);
        Assert.Equal(2, replay.Steps.Length);
        Assert.Throws<ArgumentOutOfRangeException>(() => new PrismfallEngine(new ScriptedDraws()).Spin(2));
        Assert.Throws<ArgumentException>(() => new PrismfallEngine(new ScriptedDraws()).Replay(2, "unrecognized"));
        Assert.Throws<ArgumentException>(() => PrismfallEngine.RulesSha256For("unrecognized"));
    }

    [Theory]
    [InlineData(-2)]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(3)]
    [InlineData(2001)]
    [InlineData(2002)]
    [InlineData(50050)]
    [InlineData(long.MaxValue)]
    public void InvalidWagersFailBeforeRandomDraws(long wager)
    {
        var engine = new PrismfallEngine(new ScriptedDraws());
        Assert.Throws<ArgumentOutOfRangeException>(() => engine.Spin(wager));
    }

    [Fact]
    public void FractionalProbabilityContinuesThroughTiedDigitsWithoutRounding()
    {
        var original = PrismfallMath.ForVersion(PrismfallEngine.LegacyEngineVersion);
        Assert.True(original.Expands(new ScriptedDraws(3516, 23562, 40727), 0));
        Assert.False(original.Expands(new ScriptedDraws(3516, 23562, 40729), 0));
        Assert.True(original.Expands(new ScriptedDraws(26150, 7651), 1));
        Assert.False(original.Expands(new ScriptedDraws(26150, 7653), 1));
        Assert.True(original.Expands(new ScriptedDraws(8191), 2));
        Assert.False(original.Expands(new ScriptedDraws(8192), 2));
        var current = PrismfallMath.Current;
        Assert.True(current.Expands(new ScriptedDraws(5505, 1572, 56622), 0));
        Assert.False(current.Expands(new ScriptedDraws(5505, 1572, 56624), 0));
        var previous = PrismfallMath.ForVersion(PrismfallEngine.PreviousEngineVersion);
        Assert.True(previous.Expands(new ScriptedDraws(13900, 49774), 1));
        Assert.False(previous.Expands(new ScriptedDraws(13900, 49776), 1));
        Assert.True(previous.Expands(new ScriptedDraws(7166, 54345), 2));
        Assert.False(previous.Expands(new ScriptedDraws(7166, 54347), 2));
        var v3 = PrismfallMath.ForVersion(PrismfallEngine.SevenLineEngineVersion);
        Assert.True(v3.Expands(new ScriptedDraws(15989, 59337), 1));
        Assert.False(v3.Expands(new ScriptedDraws(15989, 59339), 1));
        Assert.True(v3.Expands(new ScriptedDraws(10868, 22079), 2));
        Assert.False(v3.Expands(new ScriptedDraws(10868, 22081), 2));
        Assert.True(current.Expands(new ScriptedDraws(23591, 17486), 1));
        Assert.False(current.Expands(new ScriptedDraws(23591, 17488), 1));
        Assert.True(current.Expands(new ScriptedDraws(21607, 45082), 2));
        Assert.False(current.Expands(new ScriptedDraws(21607, 45084), 2));
        Assert.False(current.Expands(new ScriptedDraws(), 3));
    }

    [Fact]
    public void RightEdgeGreenMatchPaysFortyTwoCentsOnFiftyCentWager()
    {
        var draws = new ScriptedDraws(65535, 0, 0, 0, 5, 1);
        var outcome = new PrismfallEngine(draws).Replay(50, PrismfallEngine.SevenLineEngineVersion);
        draws.AssertConsumed();
        var step = Assert.Single(outcome.Steps);
        Assert.Empty(step.Expanded);
        Assert.Empty(step.Held);
        Assert.Equal(new PrismfallWin(1, "right", "green", 3, 42), Assert.Single(step.Wins));
        Assert.Equal(42, step.AwardPoints);
        Assert.Equal(step.AwardPoints, outcome.AwardPoints);
    }

    [Theory]
    [InlineData(50)]
    [InlineData(600)]
    [InlineData(50000)]
    public void ThreeExpansionsAttainPublishedMaximumInOnePaidRound(long wager)
    {
        var draws = new ScriptedDraws(
            0, 0, 8, 0, 2, 0, 10, 1,
            0, 1, 9, 3, 0, 11, 0,
            0, 0, 9, 0, 11, 2,
            9, 11);
        var outcome = new PrismfallEngine(draws).Spin(wager);
        draws.AssertConsumed();
        Assert.Equal(wager, outcome.WagerPoints);
        Assert.Equal(500 * wager, outcome.AwardPoints);
        Assert.Equal(outcome.AwardPoints, outcome.Steps.Sum(step => step.AwardPoints));
        Assert.Equal(4, outcome.Steps.Length);
        var nova = Assert.Single(outcome.Steps[0].Wins, win => win.Line == 13);
        Assert.Equal("supernova", nova.Symbol);
        Assert.Equal(95 * wager, nova.AwardPoints);
        int[][] expanding = [[1], [3], [2], []];
        int[][] held = [[], [1], [1, 3], [1, 2, 3]];
        for (var i = 0; i < outcome.Steps.Length; i++)
        {
            var step = outcome.Steps[i];
            Assert.Equal(expanding[i], step.Expanded);
            Assert.Equal(held[i], step.Held);
            Assert.Equal(step.Wins.Sum(win => win.AwardPoints), step.AwardPoints);
            for (var reel = 0; reel < step.Grid.Length; reel++)
            {
                var expected = held[i].Contains(reel) ? 3 : expanding[i].Contains(reel) ? 1 : 0;
                Assert.Equal(expected, step.Grid[reel].Count(symbol => symbol == PrismfallEngine.Rules.Wild));
            }
            Assert.All(step.Wins, win =>
            {
                var rules = PrismfallEngine.Rules;
                Assert.InRange(win.Count, rules.LineMatchCounts[win.Line], 5);
                var pay = rules.SymbolPercents![win.Symbol] * rules.LineMultipliersTenths[win.Line];
                Assert.Equal(wager * pay, win.AwardPoints * 1000);
            });
        }

        var json = JsonSerializer.Serialize(outcome);
        Assert.Equal(json, JsonSerializer.Serialize(JsonSerializer.Deserialize<PrismfallOutcome>(json)));
    }

    private sealed class ScriptedDraws(params int[] values) : IGameRandomSource
    {
        private int index;
        public int Next(int maximumExclusive)
        {
            Assert.InRange(maximumExclusive, 1, 65_536);
            var draw = values[index++];
            Assert.InRange(draw, 0, maximumExclusive - 1);
            return draw;
        }

        public void AssertConsumed() => Assert.Equal(values.Length, index);
    }
}
