using FortuneForge.Games.Slots;

namespace FortuneForge.Games.OceanOdyssey;

public sealed record PrismfallOutcome(long WagerPoints, long AwardPoints, PrismfallStep[] Steps);
public sealed record PrismfallStep(string[][] Grid, int[] Held, int[] Expanded, PrismfallWin[] Wins, long AwardPoints);
public sealed record PrismfallWin(int Line, string Direction, string Symbol, int Count, long AwardPoints);

/// <summary>Resolves one wager and every resulting respin before the wallet settles the round.</summary>
public sealed class PrismfallEngine(IGameRandomSource random)
{
    public const string LegacyEngineVersion = "prismfall-v1";
    public const string PreviousEngineVersion = "prismfall-v2";
    public const string SevenLineEngineVersion = "prismfall-v3";
    public const string EngineVersion = "prismfall-v4";
    public const decimal WagerPointValueInCents = 1m;
    public const long MinimumWagerPoints = 50;
    public const long MaximumWagerPoints = 50_000;
    public const long WagerIncrementPoints = 50;
    public static PrismfallRules Rules => PrismfallMath.Current.Rules;
    public static PrismfallRules RulesFor(string engineVersion) => PrismfallMath.ForVersion(engineVersion).Rules;

    public static string RulesSha256 => PrismfallMath.Current.RulesSha256;
    public static string RulesSha256For(string engineVersion) => PrismfallMath.ForVersion(engineVersion).RulesSha256;

    public static void ValidateWager(long wagerPoints) => ValidateWager(wagerPoints, Rules);
    public static void ValidateWager(long wagerPoints, string engineVersion) =>
        ValidateWager(wagerPoints, RulesFor(engineVersion));

    private static void ValidateWager(long wagerPoints, PrismfallRules rules)
    {
        if (wagerPoints < rules.MinimumWagerPoints || wagerPoints > rules.MaximumWagerPoints ||
            wagerPoints % rules.WagerIncrementPoints != 0)
            throw new ArgumentOutOfRangeException(nameof(wagerPoints));
    }

    public PrismfallOutcome Spin(long wagerPoints) => Resolve(wagerPoints, PrismfallMath.Current);

    /// <summary>Reproduce a persisted round against its recorded draws and original engine version.</summary>
    public PrismfallOutcome Replay(long wagerPoints, string engineVersion) =>
        Resolve(wagerPoints, PrismfallMath.ForVersion(engineVersion));

    private PrismfallOutcome Resolve(long wagerPoints, PrismfallMath math)
    {
        ValidateWager(wagerPoints, math.Rules);
        List<PrismfallStep> steps = [];
        List<int> available = [1, 2, 3];
        List<int> held = [];
        while (true)
        {
            var expanding = math.Expands(random, held.Count)
                ? available[random.Next(available.Count)]
                : -1;

            var grid = new string[math.Strips.Length][];
            for (var reel = 0; reel < grid.Length; reel++)
            {
                grid[reel] = held.Contains(reel)
                    ? [math.Rules.Wild, math.Rules.Wild, math.Rules.Wild]
                    : math.Window(reel, random.Next(math.Strips[reel].Length));
            }

            // Preserve the single visible wild for presentation. Scoring treats the entire reel as wild.
            if (expanding >= 0) grid[expanding][random.Next(grid[expanding].Length)] = math.Rules.Wild;
            var wins = Evaluate(math, grid, expanding, wagerPoints);
            steps.Add(new(grid, [.. held], expanding >= 0 ? [expanding] : [], wins, wins.Sum(win => win.AwardPoints)));
            if (expanding < 0) break;

            available.Remove(expanding);
            held.Add(expanding);
            held.Sort();
        }

        return new(wagerPoints, steps.Sum(step => step.AwardPoints), [.. steps]);
    }

    private static PrismfallWin[] Evaluate(PrismfallMath math, string[][] grid, int expanding, long wager)
    {
        List<PrismfallWin> wins = [];
        for (var line = 0; line < math.Rules.Lines.Length; line++)
        {
            var match = math.ScoreLine(grid, line, expanding);
            if (match.Thousandths == 0) continue;

            var amount = Math.DivRem(checked(wager * match.Thousandths), 1_000, out var remainder);
            if (remainder != 0) throw new InvalidOperationException("Prismfall requires whole-point awards.");
            wins.Add(new(line, match.Direction, match.Symbol, match.Count, amount));
        }

        return [.. wins];
    }
}
