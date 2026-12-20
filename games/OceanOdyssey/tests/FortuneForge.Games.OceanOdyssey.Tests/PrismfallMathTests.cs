using System.Numerics;
using Xunit;

namespace FortuneForge.Games.OceanOdyssey.Tests;

public sealed class PrismfallMathTests
{
    [Theory]
    [InlineData(PrismfallEngine.LegacyEngineVersion, 1_257_728)]
    [InlineData(PrismfallEngine.PreviousEngineVersion, 1_553_664)]
    [InlineData(PrismfallEngine.SevenLineEngineVersion, 46_656)]
    [InlineData(PrismfallEngine.EngineVersion, 316_368)]
    public void EveryStopAndEveryExpansionPath_GiveExactPublishedRoundStatistics(string version, int cases)
    {
        var math = PrismfallMath.ForVersion(version);
        var rules = math.Rules;
        var screens = Enumerable.Range(0, 8).Select(mask => EnumerateScreens(math, mask)).ToArray();
        Assert.Equal(cases, screens.Sum(screen => (int)screen.Total));
        var rounds = IncludeRespins(math, 0, screens);

        // Hit frequency counts an entire paid round only once, even with multiple paying steps.
        Assert.Equal(0.9609m, rules.Rtp);
        Assert.Equal(0.226m, rules.HitRate);
        Assert.Equal(rounds.Total * 9609, rounds.SumThousandths * 10);
        Assert.Equal(rounds.Total * 226, (rounds.Total - rounds.Misses) * 1000);
        Assert.Equal(rules.MaximumWin * 1000, rounds.MaxThousandths);
        if (rules.SymbolPercents is { } rates)
            Assert.All(rates.Values, rate => Assert.All(rules.LineMultipliersTenths,
                factor => Assert.Equal(0, rate * factor * rules.WagerIncrementPoints % 1000)));
        else
            Assert.All(rules.Pays.Values, pays => Assert.All(pays,
                pay => Assert.Equal(0, pay * rules.WagerIncrementPoints % 10)));
    }

    private readonly record struct Tally(BigInteger Total, BigInteger Misses, BigInteger SumThousandths, int MaxThousandths)
    {
        // Independent screens combine by Cartesian product. A miss requires every screen to miss.
        public Tally Then(Tally next) => new(Total * next.Total, Misses * next.Misses,
            SumThousandths * next.Total + Total * next.SumThousandths, MaxThousandths + next.MaxThousandths);
    }

    private static Tally IncludeRespins(PrismfallMath math, int held, Tally[] screens)
    {
        var (success, total) = math.ExpansionOdds(BitOperations.PopCount((uint)held));
        if (success == 0) return screens[held];

        var choices = new[] { 1, 2, 4 }.Where(bit => (bit & held) == 0).ToArray();
        var branches = new List<(Tally Tally, BigInteger Weight)>
        {
            (screens[held], (BigInteger)(total - success) * choices.Length)
        };
        foreach (var bit in choices)
        {
            var expanded = held | bit;
            var feature = screens[expanded].Then(IncludeRespins(math, expanded, screens));
            branches.Add((feature, (BigInteger)success));
        }

        // Compare all branches on a shared integer denominator, with no floating-point error.
        var common = branches.Aggregate(BigInteger.One, (n, branch) =>
            n * branch.Tally.Total / BigInteger.GreatestCommonDivisor(n, branch.Tally.Total));
        BigInteger misses = 0, sum = 0;
        foreach (var (tally, weight) in branches)
        {
            var factor = common / tally.Total * weight;
            misses += tally.Misses * factor;
            sum += tally.SumThousandths * factor;
        }

        return new(common * (BigInteger)total * choices.Length, misses, sum, branches.Max(b => b.Tally.MaxThousandths));
    }

    private static Tally EnumerateScreens(PrismfallMath math, int held)
    {
        var rules = math.Rules;
        var windows = math.Strips.Select((strip, reel) =>
            Enumerable.Range(0, strip.Length).Select(stop => math.Window(reel, stop)).ToArray()).ToArray();
        var grid = new string[windows.Length][];
        int total = 0, misses = 0, max = 0;
        long sum = 0;
        Visit(0);
        return new(total, misses, sum, max);

        void Visit(int reel)
        {
            if (reel == grid.Length)
            {
                var amount = 0;
                for (var line = 0; line < rules.Lines.Length; line++)
                    amount += math.ScoreLine(grid, line, -1).Thousandths;
                total++;
                if (amount == 0) misses++;
                sum += amount;
                max = Math.Max(max, amount);
                return;
            }

            if (reel is >= 1 and <= 3 && (held & (1 << (reel - 1))) != 0)
            {
                grid[reel] = [rules.Wild, rules.Wild, rules.Wild];
                Visit(reel + 1);
                return;
            }

            foreach (var window in windows[reel])
            {
                grid[reel] = window;
                Visit(reel + 1);
            }
        }
    }

    [Theory]
    [InlineData(PrismfallEngine.PreviousEngineVersion, 0)]
    [InlineData(PrismfallEngine.EngineVersion, 0)]
    [InlineData(PrismfallEngine.SevenLineEngineVersion, 6)]
    [InlineData(PrismfallEngine.EngineVersion, 6)]
    [InlineData(PrismfallEngine.EngineVersion, 7)]
    [InlineData(PrismfallEngine.EngineVersion, 13)]
    public void EveryLegalLine_ChoosesHighestAwardAndBreaksTiesAtLeft(string version, int line)
    {
        var math = PrismfallMath.ForVersion(version);
        var rules = math.Rules;
        var edgeSymbols = rules.Symbols.Where(symbol => symbol != rules.Wild).ToArray();
        var grid = new string[5][];
        foreach (var left in edgeSymbols)
        foreach (var a in rules.Symbols)
        foreach (var b in rules.Symbols)
        foreach (var c in rules.Symbols)
        foreach (var right in edgeSymbols)
        {
            string[] row = [left, a, b, c, right];
            for (var i = 0; i < row.Length; i++) grid[i] = [row[i], row[i], row[i]];

            var actual = math.ScoreLine(grid, line, -1);
            var expected = new[] { row, row.Reverse().ToArray() }.Select((cells, side) =>
            {
                var count = cells.TakeWhile(symbol => symbol == cells[0] || symbol == rules.Wild).Count();
                var pay = rules.SymbolPercents is { } percents
                    ? (count >= rules.LineMatchCounts[line] ? percents[cells[0]] * rules.LineMultipliersTenths[line] : 0)
                    : (count >= 3 ? rules.Pays[cells[0]][count - 3] * 100 : 0);
                return new PrismfallMath.Match(cells[0], count, pay, side == 0 ? "left" : "right");
            }).OrderByDescending(candidate => candidate.Thousandths).First();
            Assert.Equal(expected, actual);
        }
    }
}
