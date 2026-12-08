using FortuneForge.Games.Slots;
using FortuneForge.Games.GodsOfOlympus.Server;
using Xunit;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusTidalSurgeTests
{
    private static OlympusDivineContext Context(int played = 0) => new(true, "poseidon", 1, played, 8, 0);
    private static string[][] Board(string symbol = "3") => Enumerable.Range(0, 6)
        .Select(_ => Enumerable.Repeat(symbol, 5).ToArray()).ToArray();

    [Fact]
    public void SurgeProducesDifferentSizedClustersWithoutRepeatingPositions()
    {
        var counts = new Dictionary<int, int>();
        for (var draw = 0; draw < 100; draw++)
        {
            var first = true;
            var board = Board();
            var power = OlympusGodPowers.Apply(board, Context(), maximum =>
            {
                if (!first) return 0;
                first = false;
                Assert.Equal(100, maximum);
                return draw;
            })!;
            var count = power.Positions.Count;
            Assert.InRange(count, 2, 6);
            Assert.Equal(count, power.Positions.Distinct().Count());
            Assert.Equal(count, board.Sum(reel => reel.Count(symbol => symbol == "ACE")));
            counts[count] = counts.GetValueOrDefault(count) + 1;
        }
        Assert.Equal(new[] { 70, 18, 8, 3, 1 }, Enumerable.Range(2, 5).Select(count => counts[count]));
    }

    [Fact]
    public void SurgeOnlyAddsNewWildsAndProtectsScattersAndMultipliers()
    {
        var board = Board("FREE");
        board[0][0] = "X2";
        board[0][1] = "ACE";
        board[0][2] = "3";
        var power = OlympusGodPowers.Apply(board, Context(), maximum => maximum == 100 ? 99 : 0)!;
        Assert.Single(power.Positions);
        Assert.Equal(new GridPosition(0, 2), power.Positions[0]);
        Assert.Equal("X2", board[0][0]);
        Assert.Equal("ACE", board[0][1]);
        Assert.Equal("ACE", board[0][2]);
        Assert.Equal("FREE", board[0][3]);
        Assert.Empty(OlympusGodPowers.Apply(board, Context(), _ => 99)!.Positions);
    }

    [Fact]
    public void SurgeKeepsTheExistingPowerSchedule()
    {
        Assert.Null(OlympusGodPowers.Apply(Board(), Context(1), _ => throw new Exception("Unexpected draw")));
        Assert.Null(OlympusGodPowers.Apply(Board(), Context() with { IsBonus = false }, _ => throw new Exception("Unexpected draw")));
        Assert.NotNull(OlympusGodPowers.Apply(Board(), Context(5), _ => 0));
    }

    [Fact]
    public void AuthoritativeOutcomeIncludesTheRolledCountAndReplaysItsRecordedRandomDraws()
    {
        var engine = new GodsOfOlympusEngine(new LargeSurgeDraws());
        var outcome = engine.SpinTumble(12, divine: Context());
        Assert.Equal(6, outcome.Outcome.Divine!.Power!.Positions.Count);
        OlympusSpinEvidence.Validate(new(outcome, null, null, DateTime.UtcNow), "tidal-surge-unit-test");
    }

    private sealed class LargeSurgeDraws : IGameRandomSource
    {
        private readonly Random random = new(73182);
        public int Next(int maximumExclusive) => maximumExclusive == 100 ? 99 : random.Next(maximumExclusive);
    }
}
