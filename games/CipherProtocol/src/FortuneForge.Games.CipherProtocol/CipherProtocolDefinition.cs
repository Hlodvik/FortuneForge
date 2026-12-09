using System.Collections.Immutable;

namespace FortuneForge.Games.CipherProtocol;

/// <summary>Published paying rules and frozen native generation; the versioned book owns v3 paid-cycle probabilities.</summary>
public static class CipherProtocolDefinition
{
    public const string GameId = "cipher-protocol-v1";
    public const string MathModelId = BookMathModelId;
    // Frozen v2 source for original book cycles; never retarget this when current math advances.
    public const string NativeMathModelId = "cipher-protocol-math-v2";
    public const string PreviousMathModelId = NativeMathModelId;
    public const string BookMathModelId = "cipher-protocol-math-v3";
    public const string LegacyMathModelId = "cipher-protocol-math-v1";
    public static bool IsSupportedMathModel(string? mathModelId) =>
        mathModelId is BookMathModelId or NativeMathModelId or LegacyMathModelId;
    public const int ReelCount = 5;
    public const int RowCount = 4;
    public const int MaximumGadgetCharge = 3;
    public const int MaximumBonusSpins = 30;
    public const long BonusWinCapMultiplier = 15_000;
    public static ImmutableArray<long> WagersCents { get; } = [100, 200, 500, 1000, 2000, 5000];
    public static ImmutableArray<string> Gadgets { get; } = ["EMP", "DRONE", "HACKER", "LASER", "DECOY"];
    public static ImmutableArray<string> Royals { get; } = ["TEN", "J", "Q", "K", "A"];
    public static ImmutableArray<string> PayingSymbols { get; } =
        ["TEN", "J", "Q", "K", "A", "CASH", "RADIO", "GRENADE", "CHARGE", "DEVICE"];
    public static ImmutableArray<string> BannableSymbols { get; } = PayingSymbols[..^3];
    public static ImmutableArray<CipherProtocolIntelWeight> IntelStackWeights { get; } =
        [new(1, 70), new(2, 25), new(3, 5)];
    public static ImmutableArray<string> Symbols { get; } =
        [.. PayingSymbols, "WILD", "SCATTER", "INTEL", "CHIP"];
    // Frozen v1/v2 pool, also used to regenerate original book cycles, not v3's selection distribution.
    public static ImmutableArray<CipherProtocolSymbolWeight> SymbolWeights { get; } =
    [
        new("TEN", 14), new("J", 14), new("Q", 12), new("K", 10), new("A", 10),
        new("CASH", 8), new("RADIO", 7), new("GRENADE", 6), new("CHARGE", 5), new("DEVICE", 4),
        new("WILD", 2), new("SCATTER", 1), new("INTEL", 5), new("CHIP", 1)
    ];

    public static decimal Rate(string symbol, int reels) => (symbol, reels) switch
    {
        ("TEN", 3) => .1m, ("TEN", 4) => .3m, ("TEN", 5) => .6m,
        ("J", 3) => .1m, ("J", 4) => .3m, ("J", 5) => .8m,
        ("Q", 3) => .1m, ("Q", 4) => .4m, ("Q", 5) => 1m,
        ("K", 3) => .2m, ("K", 4) => .5m, ("K", 5) => 1.2m,
        ("A", 3) => .2m, ("A", 4) => .6m, ("A", 5) => 1.5m,
        ("CASH", 3) => .4m, ("CASH", 4) => 1.2m, ("CASH", 5) => 3m,
        ("RADIO", 3) => .5m, ("RADIO", 4) => 1.5m, ("RADIO", 5) => 4m,
        ("GRENADE", 3) => .6m, ("GRENADE", 4) => 1.8m, ("GRENADE", 5) => 5m,
        ("CHARGE", 3) => .8m, ("CHARGE", 4) => 2.4m, ("CHARGE", 5) => 7m,
        ("DEVICE", 3) => 1m, ("DEVICE", 4) => 3m, ("DEVICE", 5) => 9m,
        _ => 0m
    };

    public static void ValidateWager(long wagerCents)
    {
        if (!WagersCents.Contains(wagerCents))
            throw new ArgumentOutOfRangeException(nameof(wagerCents), "Select an available Nightwire wager.");
    }

    public static int InitialBonusSpins(int scatterCount) => scatterCount switch
    {
        >= 5 => 12,
        4 => 10,
        3 => 8,
        _ => 0
    };

    internal static int DrawIntelAmount(Func<int, int> next)
    {
        var choice = next(IntelStackWeights.Sum(entry => entry.Weight));
        foreach (var entry in IntelStackWeights)
        {
            if (choice < entry.Weight) return entry.Amount;
            choice -= entry.Weight;
        }
        throw new InvalidOperationException("The Intel stack draw is invalid.");
    }

    internal static string DrawSymbol(Func<int, int> next, IReadOnlyCollection<string> banned,
        bool ordinaryOnly = false, bool allowChips = true)
    {
        var pool = SymbolWeights.Where(entry => !banned.Contains(entry.Symbol) &&
            (allowChips || entry.Symbol != "CHIP") &&
            (!ordinaryOnly || PayingSymbols.Contains(entry.Symbol))).ToArray();
        var choice = next(pool.Sum(entry => entry.Weight));
        foreach (var entry in pool)
        {
            if (choice < entry.Weight) return entry.Symbol;
            choice -= entry.Weight;
        }
        throw new InvalidOperationException("The Nightwire symbol draw is invalid.");
    }
}

public sealed record CipherProtocolSymbolWeight(string Symbol, int Weight);
public sealed record CipherProtocolIntelWeight(int Amount, int Weight);
