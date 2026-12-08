using Xunit;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusMultiplierTests
{
    [Theory]
    [InlineData(2, 1)]
    [InlineData(3, 2)]
    [InlineData(12, 6)]
    [InlineData(2000, 1000)]
    public void EightLowSymbolsPayASmallerWinWithWholePointRounding(long wager, long expected)
    {
        var outcome = Resolve(wager, false, []);
        Assert.Equal(expected, outcome.BaseTotalPoints);
        Assert.Equal(expected, outcome.TotalPoints);
        Assert.Equal(1, outcome.Multiplier);
    }

    [Fact]
    public void BaseMultiplierCoinsAddAndMultiplyTheWholeTumblePrize()
    {
        var outcome = Resolve(12, false, ["X2","X3"]);
        Assert.Equal(6, outcome.BaseTotalPoints);
        Assert.Equal(5, outcome.Multiplier);
        Assert.Equal(5, outcome.Divine!.CollectedMultiplier);
        Assert.Equal(30, outcome.TotalPoints);
    }

    [Fact]
    public void BonusMultiplierAddsToTheSavedValueAndPersistsAfterTheAward()
    {
        var outcome = Resolve(12, true, ["X2"]);
        Assert.Equal(12, outcome.BaseTotalPoints); // The base-game reduction does not affect bonus awards.
        Assert.Equal(7, outcome.Multiplier);
        Assert.Equal(84, outcome.TotalPoints);
        var saved = new OlympusDivineState(0, 0, 7, 12, "poseidon", 5, 1, 0)
            { MathVersion = OlympusTumbleRules.CouncilEngineVersion };
        var next = OlympusDivineState.Advance(saved, 12, outcome, OlympusTumbleRules.CouncilEngineVersion);
        Assert.Equal(7, next.Multiplier);
        Assert.Equal(84, next.AwardedPoints);
        Assert.Equal(6, next.Remaining);
    }

    private static OlympusTumbleOutcome Resolve(long wager, bool bonus, string[] coins)
    {
        string[] ordinary = ["3","4","5","6","7","8","A","J"];
        var initial = Enumerable.Repeat("2", 8).Concat(coins)
            .Concat(Enumerable.Range(0, 22 - coins.Length).Select(index => ordinary[index % ordinary.Length])).ToArray();
        var model = OlympusQualifiedMath.For(bonus ? "poseidon" : null);
        var indices = initial.Concat(ordinary).Distinct().ToDictionary(symbol => symbol, symbol => OlympusTestDraws.ForSymbol(model, symbol));
        var offset = 0;
        return OlympusTumbleRules.Resolve(OlympusTumbleRules.CouncilEngineVersion, wager, false, _ =>
        {
            var index = offset++;
            return indices[index < 30 ? initial[index] : ordinary[(index - 30) % ordinary.Length]];
        }, new(bonus, bonus ? "poseidon" : null, bonus ? 5 : 1, 1, bonus ? 7 : 0, 0));
    }
}
