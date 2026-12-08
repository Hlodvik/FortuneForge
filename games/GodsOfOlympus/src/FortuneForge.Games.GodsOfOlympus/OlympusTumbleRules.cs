using FortuneForge.Games.Slots;
using System.Text.Json.Serialization;

namespace FortuneForge.Games.GodsOfOlympus;

public sealed record OlympusTumbleAward(string Symbol, long AmountPoints,
    IReadOnlyList<GridPosition> Positions);
public sealed record OlympusTumbleStep(IReadOnlyList<OlympusTumbleAward> Awards,
    IReadOnlyList<GridPosition> Cleared, IReadOnlyList<IReadOnlyList<string>> Reels,
    IReadOnlyList<IReadOnlyList<int>> DropRows, long AmountPoints);
public sealed record OlympusTumbleOutcome(IReadOnlyList<IReadOnlyList<string>> InitialReels,
    IReadOnlyList<OlympusTumbleStep> Steps, long TotalPoints)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public long? BaseTotalPoints { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Multiplier { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public OlympusDivineOutcome? Divine { get; init; }
}

public static class OlympusTumbleRules
{
    public const string LegacyEngineVersion = "olympus-tumble-demo-v1";
    public const string EngineVersionV2 = "olympus-tumble-demo-v2";
    public const string EngineVersionV3 = "olympus-tumble-demo-v3";
    public const string EngineVersion = "olympus-tumble-demo-v4";
    public const string DivineEngineVersion = "olympus-divine-v5";
    public const string QualifiedEngineVersion = "olympus-divine-v6";
    public const string CouncilEngineVersion = "olympus-divine-v7";
    public const string PatronEngineVersion = "olympus-divine-v8";
    private const int ReelCount = 6;
    private const int RowCount = 5;
    private const int MinimumMatchCount = 8;
    private const int MaximumTumbles = 12;
    private static readonly (string Symbol, decimal Multiplier, int Weight)[] LegacySymbols =
    [
        ("2",.5m,12), ("3",.75m,12), ("4",1m,12), ("5",1.5m,12),
        ("6",2m,12), ("7",3m,12), ("8",3.5m,1), ("A",4m,1), ("J",5m,1)
    ];
    private static readonly (string Symbol, decimal Multiplier, int Weight)[] V2Symbols =
    [
        ("2",.5m,17), ("3",.5m,17), ("4",1m,17), ("5",1.5m,15),
        ("6",3m,11), ("7",4.5m,8), ("8",6m,6), ("A",10m,5), ("J",20m,4)
    ];
    private static readonly (string Symbol, decimal Multiplier, int Weight)[] Symbols =
        V2Symbols.Select(value => value.Symbol == "6"
            ? (value.Symbol, 2.5m, value.Weight) : value).ToArray();
    private static readonly (string Symbol, int Value, int Weight)[] MultiplierSymbols =
        [("X2", 2, 5), ("X3", 3, 2), ("X5", 5, 1), ("X10", 10, 1)];
    private static readonly string[] MultiplierPool = Symbols
        .SelectMany(value => Enumerable.Repeat(value.Symbol, value.Weight * 2000))
        .Concat(MultiplierSymbols.SelectMany(value =>
            Enumerable.Repeat(value.Symbol, value.Weight))).ToArray();
    private static readonly string[] DivinePool = Symbols
        .SelectMany(value => Enumerable.Repeat(value.Symbol, value.Weight * 100))
        .Concat(MultiplierSymbols.SelectMany(value => Enumerable.Repeat(value.Symbol, value.Weight * 4)))
        .Concat(Enumerable.Repeat("FREE", 100)).ToArray();
    private static readonly string[][] ShowcaseReels =
    [
        ["2","3","2","8","4"], ["5","3","2","5","3"],
        ["2","A","6","3","2"], ["3","7","J","2","3"],
        ["2","8","3","4","2"], ["A","J","4","6","7"]
    ];
    private static readonly string[] ShowcaseRefills =
        ["3","4","5","6","7","8","A","J","2","3","4","5","6","7","2","3"];

    public static bool SupportsEngineVersion(string? value) =>
        value is LegacyEngineVersion or EngineVersionV2 or EngineVersionV3 or EngineVersion or DivineEngineVersion or QualifiedEngineVersion or CouncilEngineVersion or PatronEngineVersion;

    public static bool SupportsPaidEngineVersion(string? value) =>
        value is EngineVersionV2 or EngineVersionV3 or EngineVersion or DivineEngineVersion or QualifiedEngineVersion or CouncilEngineVersion or PatronEngineVersion;
    public static bool SupportsDivineEngineVersion(string? value) => value is DivineEngineVersion or QualifiedEngineVersion or CouncilEngineVersion or PatronEngineVersion;

    public static OlympusTumbleOutcome Resolve(string engineVersion, long wagerPoints,
        bool showcase, Func<int, int> nextIndex, OlympusDivineContext? divine = null)
        => ResolveCore(engineVersion, wagerPoints, showcase, nextIndex, divine, null);

    internal static OlympusTumbleOutcome ResolveQualified(long wagerPoints, Func<int, int> nextIndex,
        OlympusDivineContext divine, OlympusQualifiedMath model) =>
        ResolveCore(PatronEngineVersion, wagerPoints, false, nextIndex, divine, model);

    private static OlympusTumbleOutcome ResolveCore(string engineVersion, long wagerPoints,
        bool showcase, Func<int, int> nextIndex, OlympusDivineContext? divine, OlympusQualifiedMath? model)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(wagerPoints);
        ArgumentNullException.ThrowIfNull(nextIndex);
        var (rules, largeMultiplier) = engineVersion switch
        {
            LegacyEngineVersion => (LegacySymbols, 3),
            EngineVersionV2 => (V2Symbols, 4),
            EngineVersionV3 or EngineVersion or DivineEngineVersion => (Symbols, 4),
            QualifiedEngineVersion or CouncilEngineVersion or PatronEngineVersion => (OlympusQualifiedMath.Paytable, 4),
            _ => throw new ArgumentException("Unknown Olympus tumble rules.", nameof(engineVersion))
        };
        var isDivine = SupportsDivineEngineVersion(engineVersion);
        var qualified = engineVersion is QualifiedEngineVersion or CouncilEngineVersion or PatronEngineVersion;
        if (isDivine && (showcase || divine is null)) throw new ArgumentException("Divine rounds require authoritative context.");
        if (!isDivine && divine is not null) throw new ArgumentException("Historical rounds cannot use new powers.");
        if (qualified) model ??= OlympusQualifiedMath.For(divine!.IsBonus ? divine.God : null, engineVersion);
        if (qualified) rules = model!.Awards;
        var hasMultipliers = engineVersion == EngineVersion || isDivine;
        var pool = isDivine ? DivinePool : hasMultipliers ? MultiplierPool :
            rules.SelectMany(value => Enumerable.Repeat(value.Symbol, value.Weight)).ToArray();
        var refillIndex = 0;
        var multiplierSum = 0;
        string Draw()
        {
            var symbol = qualified ? model!.Draw(nextIndex) : pool[nextIndex(pool.Length)];
            if (hasMultipliers)
                multiplierSum += MultiplierSymbols.FirstOrDefault(value => value.Symbol == symbol).Value;
            return symbol;
        }
        string Refill() => showcase && refillIndex < ShowcaseRefills.Length
            ? ShowcaseRefills[refillIndex++] : Draw();
        var initial = showcase ? ShowcaseReels.Select(reel => reel.ToArray()).ToArray() :
            Enumerable.Range(0, ReelCount).Select(_ => Enumerable.Range(0, RowCount)
                .Select(_ => Draw()).ToArray()).ToArray();
        if (showcase && hasMultipliers)
        {
            initial[5][4] = "X2";
            multiplierSum = 2;
        }
        var reels = initial.Select(column => column.ToArray()).ToArray();
        var hadesBoostTarget = engineVersion == PatronEngineVersion && divine is { IsBonus: true, God: "hades" }
            ? OlympusGodPowers.HadesTarget(initial.SelectMany(reel => reel)) : null;
        var power = isDivine ? OlympusGodPowers.Apply(reels, divine!, nextIndex, engineVersion) : null;
        var steps = new List<OlympusTumbleStep>();
        var total = 0L;
        var clearGridPoints = 0L;
        while (steps.Count < MaximumTumbles)
        {
            var counts = reels.SelectMany(reel => reel).CountBy(symbol => symbol).ToDictionary();
            var wilds = isDivine ? counts.GetValueOrDefault("ACE") : 0;
            var wildTarget = wilds == 0 ? null : rules.OrderByDescending(rule => counts.GetValueOrDefault(rule.Symbol))
                .ThenByDescending(rule => rule.Multiplier).First().Symbol;
            var winners = rules.Select(rule => (rule.Symbol, Multiplier: rule.Multiplier *
                    (rule.Symbol == hadesBoostTarget ? OlympusQualifiedMath.HadesCommonSymbolBoost : isDivine && !qualified ? .55m : 1m),
                    Count: counts.GetValueOrDefault(rule.Symbol) + (rule.Symbol == wildTarget ? wilds : 0)))
                .Where(rule => rule.Count >= MinimumMatchCount).ToArray();
            if (winners.Length == 0) break;
            var winnerPositions = winners.ToDictionary(value => value.Symbol,
                _ => new List<GridPosition>());
            var cleared = new List<GridPosition>();
            var nextReels = new string[ReelCount][];
            var dropRows = new int[ReelCount][];
            for (var reel = 0; reel < ReelCount; reel++)
            {
                var survivors = new List<(string Symbol, int Row)>();
                for (var row = 0; row < RowCount; row++)
                {
                    var symbol = reels[reel][row];
                    if (winnerPositions.TryGetValue(symbol == "ACE" ? wildTarget ?? symbol : symbol, out var positions))
                    {
                        var position = new GridPosition(reel, row);
                        positions.Add(position); cleared.Add(position);
                    }
                    else survivors.Add((symbol, row));
                }
                var gaps = RowCount - survivors.Count;
                var next = new string[RowCount];
                var drops = new int[RowCount];
                for (var row = 0; row < gaps; row++) { next[row] = Refill(); drops[row] = gaps; }
                for (var index = 0; index < survivors.Count; index++)
                {
                    var destination = gaps + index;
                    next[destination] = survivors[index].Symbol;
                    drops[destination] = destination - survivors[index].Row;
                }
                nextReels[reel] = next; dropRows[reel] = drops;
            }
            var awards = winners.Select(rule => new OlympusTumbleAward(rule.Symbol,
                CalculateAward(wagerPoints, rule.Multiplier, rule.Count, largeMultiplier),
                winnerPositions[rule.Symbol])).ToArray();
            var amount = awards.Sum(value => value.AmountPoints);
            if (isDivine && cleared.Count == ReelCount * RowCount)
                clearGridPoints = checked(clearGridPoints + wagerPoints * 10);
            total = checked(total + amount); reels = nextReels;
            steps.Add(new(awards, cleared, reels, dropRows, amount));
        }
        if (!hasMultipliers) return new(initial, steps, total);
        var collected = total > 0 ? multiplierSum : 0;
        var multiplier = isDivine && divine!.IsBonus
            ? Math.Min(OlympusDivineState.MultiplierCap, divine.MultiplierBefore + collected)
            : total > 0 && multiplierSum > 0 ? Math.Min(multiplierSum, 25) : 1;
        if (isDivine)
        {
            var scatters = reels.Sum(column => column.Count(symbol => symbol == "FREE"));
            var awarded = divine!.IsBonus
                ? scatters >= 3 ? Math.Min(5, OlympusDivineState.MaximumSpins - divine.SpinsPlayed - divine.SpinsRemaining) : 0
                : scatters >= 4 ? OlympusCouncilRules.ForEngineVersion(engineVersion).InitialSpins : 0;
            var prize = checked(total * multiplier + clearGridPoints);
            var promise = divine.IsBonus && divine.SpinsRemaining == 1 && awarded == 0
                ? Math.Max(0, checked(wagerPoints * OlympusDivineState.PromiseMultiplier - divine.PreviousAwardedPoints - prize)) : 0;
            return new(initial, steps, checked(prize + promise))
            {
                BaseTotalPoints = total, Multiplier = multiplier,
                Divine = new(divine, power, scatters, awarded, collected, clearGridPoints, promise)
            };
        }
        return new(initial, steps, checked(total * multiplier))
        {
            BaseTotalPoints = total,
            Multiplier = multiplier
        };
    }

    private static long CalculateAward(long wagerPoints, decimal multiplier,
        int count, int largeMultiplier) => checked((long)Math.Round(
        wagerPoints * multiplier * (count >= 12 ? largeMultiplier : count >= 10 ? 2 : 1),
        MidpointRounding.AwayFromZero));
}
