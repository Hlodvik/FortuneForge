using System.Collections.Immutable;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using FortuneForge.Games.Slots;

[assembly: InternalsVisibleTo("FortuneForge.Games.OceanOdyssey.Tests")]

namespace FortuneForge.Games.OceanOdyssey;

/// <summary>V3 and later use symbol percentages and line prizes. Earlier rounds retain the length-based paytable.</summary>
public sealed record PrismfallRules(
    ImmutableArray<ImmutableArray<int>> Lines,
    ImmutableSortedDictionary<string, ImmutableArray<int>> Pays,
    ImmutableArray<string> Symbols,
    string Wild,
    decimal Rtp,
    decimal HitRate,
    int MaximumWin,
    long MinimumWagerPoints,
    long MaximumWagerPoints,
    long WagerIncrementPoints,
    decimal PointValueInCents)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public ImmutableArray<int> LineMatchCounts { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public ImmutableArray<int> LineMultipliersTenths { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ImmutableSortedDictionary<string, int>? SymbolPercents { get; init; }
}

internal sealed class PrismfallMath
{
    private const string Wild = "wild";
    private static readonly (string Symbol, int Percent, ImmutableArray<int> LegacyPay)[] HistoricalPaytable =
    [
        ("violet", 12, [5, 10, 20]),
        ("blue",   20, [5, 10, 30]),
        ("green",  28, [5, 15, 45]),
        ("orange", 40, [10, 20, 60]),
        ("gold",   48, [10, 25, 80]),
        ("seven",  60, [15, 45, 160]),
        ("crown",  80, [20, 75, 415])
    ];

    private static readonly PrismfallRules LegacyRules = new(
        Lines: [
            [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2],
            [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
            [0, 0, 1, 2, 2], [2, 2, 1, 0, 0],
            [1, 0, 1, 2, 1], [1, 2, 1, 0, 1], [0, 1, 1, 1, 0]
        ],
        Pays: HistoricalPaytable.ToImmutableSortedDictionary(entry => entry.Symbol, entry => entry.LegacyPay, StringComparer.Ordinal),
        Symbols: [.. HistoricalPaytable.Select(entry => entry.Symbol), Wild],
        Wild, Rtp: 0.9609m, HitRate: 0.226m, MaximumWin: 500,
        MinimumWagerPoints: 2, MaximumWagerPoints: 2_000, WagerIncrementPoints: 2, PointValueInCents: 25m);

    private static readonly PrismfallRules SevenLineRules = LegacyRules with
    {
        Lines = LegacyRules.Lines[..7],
        Pays = ImmutableSortedDictionary<string, ImmutableArray<int>>.Empty,
        LineMatchCounts = [3, 3, 3, 3, 5, 5, 5],
        LineMultipliersTenths = [20, 30, 50, 100, 450, 750, 1_400],
        SymbolPercents = HistoricalPaytable.ToImmutableSortedDictionary(entry => entry.Symbol, entry => entry.Percent, StringComparer.Ordinal),
        MinimumWagerPoints = PrismfallEngine.MinimumWagerPoints,
        MaximumWagerPoints = PrismfallEngine.MaximumWagerPoints,
        WagerIncrementPoints = PrismfallEngine.WagerIncrementPoints,
        PointValueInCents = PrismfallEngine.WagerPointValueInCents
    };

    private static readonly (string Symbol, int Percent)[] Paytable =
    [
        ("violet", 12), ("blue", 20), ("green", 28), ("gold", 40),
        ("orange", 48), ("crown", 60), ("supernova", 100)
    ];

    private static readonly PrismfallRules CurrentRules = SevenLineRules with
    {
        Lines = [.. LegacyRules.Lines, [2, 1, 1, 1, 2], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [1, 0, 1, 0, 1]],
        LineMatchCounts = [3, 3, 3, 3, 3, 3, 3, 5, 5, 5, 5, 5, 5, 5],
        LineMultipliersTenths = [5, 10, 15, 20, 30, 35, 45, 50, 100, 150, 250, 500, 750, 950],
        Symbols = [.. Paytable.Select(entry => entry.Symbol), Wild],
        SymbolPercents = Paytable.ToImmutableSortedDictionary(entry => entry.Symbol, entry => entry.Percent, StringComparer.Ordinal)
    };

    // Each stop names the top of a three-symbol window on a circular strip.
    private static readonly ImmutableArray<ImmutableArray<string>> OriginalStrips =
    [
        HistoricalStrip(1, 1, 6, 0, 0, 1, 1, 3, 4, 5, 2, 2, 0, 0, 2, 2),
        HistoricalStrip(4, 4, 1, 3, 3, 0, 0, 5, 5, 2, 2, 6, 3, 3, 4, 4),
        HistoricalStrip(6, 6, 2, 1, 5, 1, 3, 4, 6, 0, 5, 0, 6, 6, 5, 5),
        HistoricalStrip(6, 4, 4, 0, 0, 3, 3, 1, 5, 5, 2, 3, 3, 2, 4, 4),
        HistoricalStrip(0, 0, 2, 2, 3, 1, 5, 4, 1, 6, 1, 1, 0, 0, 2, 2)
    ];

    private static ImmutableArray<string> HistoricalStrip(params int[] indexes) =>
        [.. indexes.Select(index => HistoricalPaytable[index].Symbol)];

    internal string[] Window(int reel, int stop)
    {
        var strip = Strips[reel];
        return [strip[stop], strip[(stop + 1) % strip.Length], strip[(stop + 2) % strip.Length]];
    }

    // Keep v1 weights in their original representation so recorded draw bounds and digests stay stable.
    private static readonly UInt128 NoExpansion = (UInt128)65_834_455_547_344_002_791_520m;
    private static readonly UInt128 OneExpansion = (UInt128)2_243_251_343_270_015_107_757m;
    private static readonly UInt128 MultipleExpansions = (UInt128)1_489_398_731_832_158_478_848m;

    private static readonly PrismfallMath Original = new(PrismfallEngine.LegacyEngineVersion, LegacyRules, OriginalStrips,
    [
        (OneExpansion + MultipleExpansions, NoExpansion + OneExpansion + MultipleExpansions),
        (MultipleExpansions, OneExpansion + MultipleExpansions),
        (1, 8)
    ]);

    // Duplicate the last four center stops. The circular seam and all existing windows are preserved.
    private static readonly UInt128 FeatureWeight = (UInt128)321_505_509_659_734_825_740m;
    private static readonly UInt128 SecondWeight = (UInt128)68_194_134_123_730_867_591m;
    private static readonly UInt128 ThirdWeight = (UInt128)7_457_515_202_913_289_596m;

    private static readonly PrismfallMath Previous = new(PrismfallEngine.PreviousEngineVersion, LegacyRules,
        OriginalStrips.SetItem(2, OriginalStrips[2].AddRange(OriginalStrips[2].AsSpan(12, 4))),
        [(21, 250), (SecondWeight, FeatureWeight), (ThirdWeight, SecondWeight)]);

    // V3 weights solve the two whole-round constraints after fixing the initial chance to 21/250.
    private static readonly UInt128 V3FeatureWeight = 1_841_709_502_079_139;
    private static readonly UInt128 V3SecondWeight = 449_352_428_799_021;
    private static readonly UInt128 V3ThirdWeight = 74_519_555_586_605;

    private static readonly PrismfallMath SevenLine = new(PrismfallEngine.SevenLineEngineVersion, SevenLineRules,
    [
        HistoricalStrip(1, 4, 0, 3, 6, 2, 0, 5),
        HistoricalStrip(3, 2, 5, 0, 1, 4, 6, 1),
        HistoricalStrip(2, 5, 1, 3, 0, 0, 6, 4),
        HistoricalStrip(4, 6, 1, 0, 3, 2, 5, 0),
        HistoricalStrip(5, 2, 3, 6, 1, 4, 0, 1)
    ], [(21, 250), (V3SecondWeight, V3FeatureWeight), (V3ThirdWeight, V3SecondWeight)]);

    private static ImmutableArray<string> Strip(params int[] indexes) =>
        [.. indexes.Select(index => Paytable[index].Symbol)];

    // V4 keeps the first expansion at 8.4%. See MATH.md for the exact whole-round solve.
    internal static PrismfallMath Current { get; } = new(PrismfallEngine.EngineVersion, CurrentRules,
    [
        Strip(0, 1, 0, 2, 1, 0, 1, 4, 0, 6, 3, 5),
        Strip(3, 2, 4, 1, 2, 3, 2, 5, 0, 3, 6, 2),
        Strip(0, 4, 4, 6, 5, 5, 1, 2, 3, 4, 4, 5),
        Strip(6, 2, 3, 2, 4, 0, 2, 5, 3, 2, 3, 1),
        Strip(0, 5, 1, 0, 2, 0, 1, 4, 0, 1, 3, 6)
    ],
    [
        (21, 250),
        (136_726_333_149_325_289, 379_822_628_043_851_076),
        (1_126_991_248_361_538_961, 3_418_158_328_733_132_225)
    ]);

    internal static PrismfallMath ForVersion(string version) => version switch
    {
        PrismfallEngine.EngineVersion => Current,
        PrismfallEngine.SevenLineEngineVersion => SevenLine,
        PrismfallEngine.PreviousEngineVersion => Previous,
        PrismfallEngine.LegacyEngineVersion => Original,
        _ => throw new ArgumentException("Unknown Prismfall engine version.", nameof(version))
    };

    internal PrismfallRules Rules { get; }
    internal ImmutableArray<ImmutableArray<string>> Strips { get; }
    internal string RulesSha256 { get; }
    private readonly ImmutableArray<(UInt128 Success, UInt128 Total)> expansionOdds;

    private PrismfallMath(string version, PrismfallRules rules, ImmutableArray<ImmutableArray<string>> strips,
        ImmutableArray<(UInt128 Success, UInt128 Total)> probabilities)
    {
        Rules = rules;
        Strips = strips;
        expansionOdds = probabilities.Add((0, 1));
        // Preserve the original canonical JSON field order, including the terminal zero probability.
        RulesSha256 = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            EngineVersion = version,
            Rules,
            Strips,
            ExpansionOdds = expansionOdds.Select(odds => new { odds.Success, odds.Total })
        })));
    }

    internal (UInt128 Success, UInt128 Total) ExpansionOdds(int heldCount) => expansionOdds[heldCount];

    // Compare the digits of a uniform random fraction with the exact probability in base 65536.
    // Only a tied digit needs another draw. Every bound fits the platform's recorded-draw format.
    internal bool Expands(IGameRandomSource random, int heldCount)
    {
        const int radix = 65_536;
        var (success, total) = ExpansionOdds(heldCount);
        while (success > 0)
        {
            var (digit, remainder) = UInt128.DivRem(success * radix, total);
            var draw = (uint)random.Next(radix);
            if (draw != digit) return draw < digit;
            success = remainder;
        }

        return false;
    }

    internal readonly record struct Match(string Symbol, int Count, int Thousandths, string Direction);

    internal Match ScoreLine(string[][] grid, int line, int expandingReel)
    {
        var left = FromEdge(grid, line, expandingReel, 0, 1);
        if (left.Count == grid.Length) return left;
        var right = FromEdge(grid, line, expandingReel, grid.Length - 1, -1);
        return right.Thousandths > left.Thousandths ? right : left;
    }

    private Match FromEdge(string[][] grid, int line, int expandingReel, int edge, int delta)
    {
        var rows = Rules.Lines[line];
        var symbol = grid[edge][rows[edge]];
        var count = 1;
        for (var reel = edge + delta; (uint)reel < grid.Length; reel += delta)
        {
            var cell = grid[reel][rows[reel]];
            if (reel != expandingReel && cell != Wild && cell != symbol) break;
            count++;
        }

        var amount = 0;
        if (Rules.SymbolPercents is { } percents)
        {
            if (count >= Rules.LineMatchCounts[line])
                amount = percents[symbol] * Rules.LineMultipliersTenths[line];
        }
        else if (count >= 3)
        {
            amount = Rules.Pays[symbol][count - 3] * 100;
        }
        return new(symbol, count, amount, delta > 0 ? "left" : "right");
    }
}
