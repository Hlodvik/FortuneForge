using System.Text.Json;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.NeonNights;

/// <summary>
/// Neon arcade model with separate rules for Car Plays.
/// </summary>
public static class NeonArcadeSlotDefinitions
{
    public const string GameId = "neon-nights-v1";
    public const decimal PreviousBasePayoutMultiplier = 0.82m;
    public static decimal PayoutMultiplier { get; } = NeonPayoutSchedule.BaseLineScale;
    public static decimal CarPayoutMultiplier { get; } = NeonPayoutSchedule.CarLineScale;
    public static decimal MinimumCombinedRtp => NeonPayoutSchedule.MinimumCombinedRtp;
    public static decimal MaximumCombinedRtp => NeonPayoutSchedule.MaximumCombinedRtp;
    public const string PreviousModelId = "neon-arcade-local-v2";
    public const string PreviousDiscoModelId = "neon-arcade-local-v3";
    public const string PreviousClusterModelId = "neon-arcade-local-v4";
    public const string PreviousCarModelId = "neon-arcade-local-v5";
    public const string ModelId = "neon-arcade-local-v6";
    public const string LegacyEngineVersion = "neon-arcade-prototype-v2";
    public const string BaseOnlyEngineVersion = "neon-arcade-special-plays-v3";
    public const string PreviousEngineVersion = "neon-arcade-special-plays-v4";
    public const string PreviousPaidEngineVersion = "neon-arcade-special-plays-v5";
    public const string PreviousExpandedEngineVersion = "neon-arcade-special-plays-v6";
    public const string PreviousDiscoEngineVersion = "neon-arcade-special-plays-v7";
    public const string PreviousCascadeEngineVersion = "neon-arcade-special-plays-v8";
    public const string PreviousClusterEngineVersion = "neon-arcade-special-plays-v9";
    public const string PreviousCarEngineVersion = "neon-arcade-special-plays-v10";
    public const string PreviousTwelvePlayEngineVersion = "neon-arcade-special-plays-v11";
    public const string PreviousMultiplierCarryEngineVersion = "neon-arcade-special-plays-v12";
    public const string PreviousDiscoMathEngineVersion = "neon-arcade-special-plays-v13";
    public const string PreviousNitroEngineVersion = "neon-arcade-special-plays-v14";
    public const string PreviousPayoutScheduleEngineVersion = "neon-arcade-special-plays-v15";
    public const string PreviousNitroChoiceEngineVersion = "neon-arcade-special-plays-v16";
    internal const string ExpandedCarPaylinesEngineVersion = "neon-arcade-special-plays-v17";
    public const string PreviousDiscoWildEngineVersion = "neon-arcade-special-plays-v18";
    public const string PreviousCombinedRtpEngineVersion = "neon-arcade-special-plays-v19";
    public const string PreviousRareSpecialsEngineVersion = "neon-arcade-special-plays-v20";
    public const string PreviousFrequencyEngineVersion = "neon-arcade-special-plays-v21";
    public const string EngineVersion = "neon-arcade-special-plays-v22";
    public const string SymbolSetId = "neon-arcade-symbols-v3";
    public const string PreviousReelSetId = "neon-arcade-reels-v4";
    public const string PreviousFrequencyReelSetId = "neon-arcade-reels-v5";
    public const string ReelSetId = "neon-arcade-reels-v6";
    public const string PreviousPaytableId = "neon-arcade-paytable-v3";
    public const string PaytableId = "neon-arcade-paytable-v4";
    public const string CarSymbolSetId = "neon-car-symbols-v1";
    public const string PreviousCarReelSetId = "neon-car-reels-v1";
    public const string CarReelSetId = "neon-car-reels-v2";
    public const string CarPaytableId = "neon-car-paytable-v1";
    public const decimal BoostPercentPerBonusSymbol = 25m;
    public const int SpecialPlaySpins = 7;
    public const int PreviousDiscoPlaySpins = 10;
    public const int DiscoPlaySpins = 12;
    public const long TripleSevenPatternMultiplier = 12;
    public const int StopsPerReel = 4096;
    private const int PreviousMaximumWagerPoints = 50_000;
    private static readonly JsonElement Wagering = LoadWagering();
    private const int NitroStopsPerCarReel = 112;

    public static GameDefinition CreateGame(string engineVersion = EngineVersion) => new()
    {
        Id = GameId,
        Layout = new() { ReelCount = 5, VisibleRows = 4, PaylineCount = 23 },
        Symbols = CreateSymbolRules(new()
        {
            SymbolSetId = SymbolSetId, WildSymbolId = "ACE",
            WildSubstitutionMatchLengths = [3, 5]
        }),
        Matching = new() { MinimumRunLength = 3, AllowMultipleRunsPerPayline = true },
        Math = new()
        {
            ReelSetId = BaseReelSetIdForEngine(engineVersion), PaytableId = PaytableId,
            PayoutMultiplier = BasePayoutMultiplierForEngine(engineVersion),
            FiveMatchPityMissLimit = UsesOutcomeBook(engineVersion) ? null : 12,
            PaylinePayoutSteps = Enumerable.Repeat(0, 23).ToList(), Targets = new()
        },
        Wagering = CreateCentWagering(),
        Paylines =
        [
            [0,0,0,0,0], [1,1,1,1,1], [2,2,2,2,2], [3,3,3,3,3],
            [0,1,2,1,0], [1,2,3,2,1], [3,2,1,2,3], [2,1,0,1,2],
            [0,1,1,1,0], [1,2,2,2,1], [2,3,3,3,2], [3,2,2,2,3],
            [2,1,1,1,2], [0,0,1,2,3], [3,3,2,1,0], [0,1,2,3,3],
            [3,2,1,0,0], [0,1,0,1,0], [1,2,1,2,1], [2,3,2,3,2],
            [1,0,1,0,1], [2,1,2,1,2], [3,2,3,2,3]
        ]
    };

    public static bool SupportsSpecialPlays(string? engineVersion) =>
        engineVersion == BaseOnlyEngineVersion || SupportsFreeSpinRetriggers(engineVersion);

    public static bool SupportsFreeSpinRetriggers(string? engineVersion) =>
        engineVersion is PreviousEngineVersion or PreviousPaidEngineVersion || UsesExpandedArcadeGrid(engineVersion);

    public static bool UsesExpandedArcadeGrid(string? engineVersion) =>
        engineVersion is PreviousExpandedEngineVersion or PreviousDiscoEngineVersion || SupportsDiscoCascade(engineVersion);

    public static bool SupportsDiscoCascade(string? engineVersion) =>
        engineVersion == PreviousCascadeEngineVersion || SupportsClusterDisco(engineVersion);

    public static bool SupportsClusterDisco(string? engineVersion) =>
        engineVersion == PreviousClusterEngineVersion || UsesPaidCarPlays(engineVersion);

    public static bool UsesPaidCarPlays(string? engineVersion) =>
        engineVersion == PreviousCarEngineVersion || UsesTwelveDiscoPlays(engineVersion);

    private static bool UsesTwelveDiscoPlays(string? engineVersion) =>
        engineVersion == PreviousTwelvePlayEngineVersion || SupportsDiscoMultiplierCarry(engineVersion);

    public static bool SupportsDiscoMultiplierCarry(string? engineVersion) =>
        engineVersion == PreviousMultiplierCarryEngineVersion || UsesCurrentDiscoMath(engineVersion);

    public static bool UsesCurrentDiscoMath(string? engineVersion) =>
        engineVersion == PreviousDiscoMathEngineVersion || SupportsNitroWild(engineVersion);

    public static bool SupportsNitroWild(string? engineVersion) =>
        engineVersion is PreviousNitroEngineVersion or PreviousPayoutScheduleEngineVersion || SupportsNitroChoice(engineVersion);

    internal static bool SupportsNitroChoice(string? engineVersion) =>
        engineVersion == PreviousNitroChoiceEngineVersion || UsesExpandedCarPaylines(engineVersion);

    internal static bool UsesExpandedCarPaylines(string? engineVersion) =>
        engineVersion is ExpandedCarPaylinesEngineVersion or PreviousDiscoWildEngineVersion or
            PreviousCombinedRtpEngineVersion or PreviousRareSpecialsEngineVersion or PreviousFrequencyEngineVersion or EngineVersion;

    internal static bool SupportsDiscoWild(string? engineVersion) =>
        engineVersion is PreviousCombinedRtpEngineVersion or PreviousRareSpecialsEngineVersion or PreviousFrequencyEngineVersion or EngineVersion;

    internal static bool UsesThreeAndFiveSymbolRuns(string? engineVersion) =>
        engineVersion is PreviousRareSpecialsEngineVersion or PreviousFrequencyEngineVersion or EngineVersion;

    public static bool UsesOutcomeBook(string? engineVersion) => engineVersion == EngineVersion;

    public static bool IsSupportedMathVersion(string? engineVersion) =>
        engineVersion is PreviousRareSpecialsEngineVersion or PreviousFrequencyEngineVersion or EngineVersion;

    public static string BaseReelSetIdForEngine(string engineVersion) => engineVersion == EngineVersion ? ReelSetId :
        engineVersion == PreviousFrequencyEngineVersion ? PreviousFrequencyReelSetId : PreviousReelSetId;

    public static string CarReelSetIdForEngine(string engineVersion) =>
        UsesOutcomeBook(engineVersion) ? CarReelSetId : PreviousCarReelSetId;

    internal static decimal BasePayoutMultiplierForEngine(string engineVersion) => engineVersion == EngineVersion ? PayoutMultiplier :
        engineVersion == PreviousFrequencyEngineVersion ? NeonPayoutSchedule.PreviousFrequencyBaseLineScale :
        NeonPayoutSchedule.PreviousRareSpecialsBaseLineScale;

    internal static bool UsesCurrentPayoutSchedule(string? engineVersion) =>
        engineVersion == PreviousPayoutScheduleEngineVersion || SupportsNitroChoice(engineVersion);

    internal static decimal CarPayoutMultiplierForEngine(string engineVersion, decimal basePayoutMultiplier) =>
        engineVersion == EngineVersion ? CarPayoutMultiplier :
        engineVersion == PreviousFrequencyEngineVersion ? NeonPayoutSchedule.PreviousFrequencyCarLineScale :
        engineVersion == PreviousRareSpecialsEngineVersion ? NeonPayoutSchedule.PreviousRareSpecialsCarLineScale :
        UsesCurrentPayoutSchedule(engineVersion) ? NeonPayoutSchedule.PreviousCarLineScale : basePayoutMultiplier;

    public static bool SupportsPackageReplay(string? engineVersion) =>
        SupportsDiscoCascade(engineVersion);

    public static string ModelIdForEngine(string? engineVersion) =>
        UsesTwelveDiscoPlays(engineVersion) ? ModelId :
        engineVersion == PreviousCarEngineVersion ? PreviousCarModelId :
        engineVersion is PreviousCascadeEngineVersion or PreviousClusterEngineVersion ? PreviousClusterModelId :
        engineVersion == PreviousDiscoEngineVersion ? PreviousDiscoModelId : PreviousModelId;

    public static long TripleSevenMultiplierForEngine(string? engineVersion) =>
        engineVersion == PreviousPaidEngineVersion || UsesExpandedArcadeGrid(engineVersion)
            ? TripleSevenPatternMultiplier : 3;

    private static readonly (string Symbol, int Count)[] Weights =
    [
        ("2", 232), ("4", 232), ("5", 232), ("7", 232),
        ("3", 927), ("SEAL_SYNC", 512), ("SEAL_ROWS", 836), ("SEAL_PAW", 512),
        ("BANANA", 202), ("ACE", 160), ("FREE", 16),
        ("6", 2), ("POWER", 1)
    ];

    // Seven activator stops per base reel yield about one entry per thirty
    // four-row spins. Alternate their split to retain approximately two Car
    // entries per Disco entry without changing the established Car strips.
    private static readonly (int Car, int Disco)[] BaseActivatorStops =
        [(5, 2), (5, 2), (4, 3), (5, 2), (4, 3)];

    private static readonly (string Symbol, long Three, long Five)[] PreviousPayouts =
    [
        ("2", 1, 4), ("3", 1, 2), ("4", 1, 7), ("5", 2, 6),
        ("7", 3, 11), ("ACE", 5, 18),
        ("SEAL_SYNC", 1, 4), ("SEAL_ROWS", 1, 5), ("SEAL_PAW", 2, 8)
    ];

    private static readonly (string Symbol, long Three, long Five)[] Payouts =
        PreviousPayouts.Where(row => row.Symbol != "ACE").ToArray();

    public static bool IsModel(GameDefinition game) => game.Math.PaytableId is PaytableId or PreviousPaytableId;

    public static bool IsOrdinaryPayingSymbol(string symbolId) =>
        Payouts.Any(row => row.Symbol == symbolId);

    public static GameSymbolRules CreateSymbolRules(GameSymbolRules source) => new()
    {
        SymbolSetId = SymbolSetId,
        WildSymbolId = source.WildSymbolId,
        NativeWildMatchLengths = [],
        WildSubstitutionMatchLengths = [3, 5],
        PaylineSymbolIds = Payouts.Select(row => row.Symbol).ToList()
    };

    public static SymbolSetDefinition CreateSymbolSet() => new()
    {
        Id = SymbolSetId,
        Symbols = Weights.Select(row => new SymbolDefinition { Id = row.Symbol }).ToList()
    };

    public static SymbolSetDefinition CreateCarSymbolSet() => new()
    {
        Id = CarSymbolSetId,
        Symbols = [.. CreateSymbolSet().Symbols, new() { Id = NeonNitroWild.SymbolId }]
    };

    public static PaytableDefinition CreatePaytable() => CreatePaytable(PaytableId, Payouts);
    public static PaytableDefinition CreateCarPaytable() => CreatePaytable(CarPaytableId, Payouts, CarSymbolSetId);

    public static PaytableDefinition CreatePreviousPaytable() =>
        CreatePaytable(PreviousPaytableId, PreviousPayouts);

    private static PaytableDefinition CreatePaytable(string id,
        IEnumerable<(string Symbol, long Three, long Five)> payouts, string symbolSetId = SymbolSetId) => new()
    {
        Id = id,
        SymbolSetId = symbolSetId,
        Rules = payouts.SelectMany(row => new[]
        {
            new PayoutRule { SymbolId = row.Symbol, MatchLength = 3, Multiplier = row.Three },
            new PayoutRule { SymbolId = row.Symbol, MatchLength = 5, Multiplier = row.Five }
        }).ToList()
    };

    public static bool IsValidCarryWager(long wagerPoints) =>
        // Existing Car rounds keep their triggering wager after the limit changes.
        wagerPoints >= Wagering.GetProperty("minimumPoints").GetInt64() && wagerPoints <= PreviousMaximumWagerPoints;

    public static void ValidateCarryWager(long wagerPoints)
    {
        if (!IsValidCarryWager(wagerPoints))
            throw new ArgumentOutOfRangeException(nameof(wagerPoints), "The Neon bonus wager is outside the supported range.");
    }

    public static GameWageringDefinition CreateCentWagering() => new()
    {
        PointValueInCents = 1m,
        MinimumWagerPoints = Wagering.GetProperty("minimumPoints").GetInt64(),
        MaximumWagerPoints = Wagering.GetProperty("maximumPoints").GetInt64(),
        WagerIncrementPoints = Wagering.GetProperty("incrementPoints").GetInt64()
    };

    private static JsonElement LoadWagering()
    {
        using var source = typeof(NeonArcadeSlotDefinitions).Assembly
            .GetManifestResourceStream("NeonNights.Wagering.json")
            ?? throw new InvalidOperationException("The Neon Nights wager configuration is missing.");
        using var document = JsonDocument.Parse(source);
        return document.RootElement.Clone();
    }

    public static ReelSetDefinition CreateReelSet() => new()
    {
        Id = ReelSetId,
        SymbolSetId = SymbolSetId,
        Reels = Enumerable.Range(0, 5).Select(reel => CreateStrip(reel, 0, currentBase: true, jackpotRows: 4)).ToList()
    };

    public static ReelSetDefinition CreatePreviousFrequencyReelSet() => new()
    {
        Id = PreviousFrequencyReelSetId,
        SymbolSetId = SymbolSetId,
        Reels = Enumerable.Range(0, 5).Select(reel => CreateStrip(reel, 0, currentBase: true)).ToList()
    };

    public static ReelSetDefinition CreatePreviousReelSet() => new()
    {
        Id = PreviousReelSetId,
        SymbolSetId = SymbolSetId,
        Reels = Enumerable.Range(0, 5).Select(reel => CreateStrip(reel, 0)).ToList()
    };

    public static ReelSetDefinition CreateCarReelSet() => new()
    {
        Id = CarReelSetId,
        SymbolSetId = CarSymbolSetId,
        Reels = Enumerable.Range(0, 5).Select(reel => CreateStrip(reel, NitroStopsPerCarReel, jackpotRows: 7)).ToList()
    };

    public static ReelSetDefinition CreatePreviousCarReelSet() => new()
    {
        Id = PreviousCarReelSetId,
        SymbolSetId = CarSymbolSetId,
        Reels = Enumerable.Range(0, 5).Select(reel => CreateStrip(reel, NitroStopsPerCarReel)).ToList()
    };

    private static List<string> CreateStrip(int reel, int nitroStops, bool currentBase = false, int jackpotRows = 0)
    {
        var strip = Weights.SelectMany(row => Enumerable.Repeat(row.Symbol, row.Count)).ToList();
        if (strip.Count != StopsPerReel) throw new InvalidOperationException("Invalid Neon reel weights.");
        if (currentBase)
        {
            var (car, disco) = BaseActivatorStops[reel];
            ReplaceCassetteStops(strip, "6", car - Weights.Single(row => row.Symbol == "6").Count);
            ReplaceCassetteStops(strip, "POWER", disco - Weights.Single(row => row.Symbol == "POWER").Count);
        }
        if (nitroStops > 0)
        {
            // Replace Cassette stops before the shared shuffle to preserve every other symbol's stop.
            ReplaceCassetteStops(strip, NeonNitroWild.SymbolId, nitroStops);
        }
        // Versioned, deterministic authoring permutation. Actual stop selection
        // still uses the engine's cryptographic random source.
        var state = unchecked(0x4e454f4eu + (uint)reel * 0x9e3779b9u);
        for (var index = strip.Count - 1; index > 0; index--)
        {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            var other = (int)(state % (uint)(index + 1));
            (strip[index], strip[other]) = (strip[other], strip[index]);
        }
        // The weighted native book can select the real full-board jackpot stop.
        // Historical strips bypass this authoring change and retain every stop.
        for (var row = 0; row < jackpotRows; row++) strip[row] = "BANANA";
        return strip;
    }

    private static void ReplaceCassetteStops(List<string> strip, string symbol, int count)
    {
        var start = strip.IndexOf("3");
        for (var index = 0; index < count; index++) strip[start + index] = symbol;
    }
}
