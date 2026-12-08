using Xunit;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusHadesBoostTests
{
    [Theory]
    [InlineData(2, 3)]
    [InlineData(3, 4)]
    [InlineData(12, 15)]
    [InlineData(2000, 2500)]
    public void MostCommonSymbolPaysMoreWithCorrectWholePointRounding(long wager, long expected)
    {
        var result = Resolve(wager, true);
        var award = Assert.Single(Assert.Single(result.Steps).Awards);
        Assert.Equal("2", award.Symbol);
        Assert.Equal(expected, award.AmountPoints);
        Assert.Equal(expected, result.TotalPoints);
    }

    [Fact]
    public void BoostIsScopedToHadesBonusAndUsesTheSameTargetAsHisConversion()
    {
        Assert.Equal(6, Resolve(12, false).TotalPoints);
        Assert.Equal(12, Resolve(12, true, "zeus").TotalPoints);
        Assert.Equal(12, Resolve(12, true, "poseidon").TotalPoints);
        var initial = new[] { "2", "3", "3", "2", "FREE", "ACE", "X5" };
        Assert.Equal("2", OlympusGodPowers.HadesTarget(initial));
        Assert.Null(OlympusGodPowers.HadesTarget(["FREE", "ACE", "X2"]));
    }

    private static OlympusTumbleOutcome Resolve(long wager, bool bonus, string god = "hades")
    {
        var offset = 0;
        var model = OlympusQualifiedMath.For(bonus ? god : null);
        int[] remaining = new[] { "3","4","5","6","7","8","A","J" }
            .Select(symbol => OlympusTestDraws.ForSymbol(model, symbol)).ToArray();
        return OlympusTumbleRules.Resolve(OlympusTumbleRules.CouncilEngineVersion, wager, false, maximum =>
        {
            var position = offset++;
            if (position < 8) return 0;
            return position < 30 ? remaining[(position - 8) % remaining.Length] : maximum - 1;
        }, new(bonus, bonus ? god : null, 1, 1, bonus ? 7 : 0, 0));
    }
}
