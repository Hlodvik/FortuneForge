using Xunit;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusGodPowerTests
{
    [Fact]
    public void HadesSpreadsTheMostCommonSymbolToSixOtherPositionsAndProtectsScattersAndCoins()
    {
        var board = Enumerable.Range(0, 6).Select(_ => new[] { "3", "4", "5", "6", "7" }).ToArray();
        board[0] = ["3", "3", "3", "FREE", "X5"];
        var power = OlympusGodPowers.Apply(board, new(true, "hades", 1, 0, 8, 0), _ => 0)!;
        Assert.Equal(6, power.Positions.Count);
        Assert.Equal(6, power.Positions.Distinct().Count());
        Assert.All(power.Positions, position => Assert.Equal("3", board[position.Reel][position.Row]));
        Assert.Equal(14, board.Sum(reel => reel.Count(symbol => symbol == "3")));
        Assert.Equal("FREE", board[0][3]);
        Assert.Equal("X5", board[0][4]);
    }

    [Theory]
    [InlineData("zeus")]
    [InlineData("poseidon")]
    [InlineData("hades")]
    public void EachPatronActsOnSpinsOneAndSixButNeverOnBaseSpins(string god)
    {
        string[][] Board() => Enumerable.Range(0, 6).Select(_ => new[] { "2", "3", "4", "5", "6" }).ToArray();
        foreach (var played in new[] { 0, 5 })
            Assert.NotNull(OlympusGodPowers.Apply(Board(), new(true, god, 1, played, 8 - played, 0), _ => 0));
        foreach (var played in new[] { 1, 2, 3, 4, 6, 7 })
            Assert.Null(OlympusGodPowers.Apply(Board(), new(true, god, 1, played, 8 - played, 0), _ => throw new Exception("No power draw expected")));
        Assert.Null(OlympusGodPowers.Apply(Board(), new(false, god, 1, 0, 0, 0), _ => throw new Exception("No power draw expected")));
    }

    [Theory]
    [InlineData(0, "8")]
    [InlineData(1, "A")]
    [InlineData(2, "J")]
    public void ZeusOnlyUpgradesChalicesAndEmeraldsWithoutCreatingOrChangingWilds(int draw, string upgraded)
    {
        var board = Enumerable.Range(0, 6).Select(_ => Enumerable.Repeat("4", 5).ToArray()).ToArray();
        board[0] = ["2", "3", "ACE", "FREE", "X5"];
        var power = OlympusGodPowers.Apply(board, new(true, "zeus", 1, 0, 8, 0), maximum =>
        {
            Assert.Equal(3, maximum);
            return draw;
        })!;
        Assert.Equal(2, power.Positions.Count);
        Assert.Equal(upgraded, board[0][0]);
        Assert.Equal(upgraded, board[0][1]);
        Assert.Equal("ACE", board[0][2]);
        Assert.Equal("FREE", board[0][3]);
        Assert.Equal("X5", board[0][4]);
        Assert.Equal("4", board[1][0]);
        Assert.Equal(1, board.Sum(reel => reel.Count(symbol => symbol == "ACE")));
    }
}
