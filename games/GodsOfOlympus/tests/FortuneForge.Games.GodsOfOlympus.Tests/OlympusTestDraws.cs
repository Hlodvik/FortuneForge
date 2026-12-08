namespace FortuneForge.Games.GodsOfOlympus.Tests;

/// <summary>Test-only deterministic inputs to the actual production draw table.</summary>
internal static class OlympusTestDraws
{
    private static readonly string[] Order = ["2","3","4","5","6","7","8","A","J","X2","X3","X5","X10","FREE"];
    internal static int ForSymbol(OlympusQualifiedMath model, string symbol)
    {
        var target = Array.IndexOf(Order, symbol);
        var low = 0;
        var high = model.DrawDomain - 1;
        while (low < high)
        {
            var middle = low + (high - low) / 2;
            if (Array.IndexOf(Order, model.Draw(_ => middle)) < target) low = middle + 1;
            else high = middle;
        }
        if (model.Draw(_ => low) != symbol) throw new ArgumentException("Symbol is absent from this production model.");
        return low;
    }
}
