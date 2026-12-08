using System.Text.Json;
using System.Text.Json.Serialization;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.GodsOfOlympus;

public sealed record OlympusDivineState(int Charge, long FundedWagerPoints, int Remaining,
    long WagerPoints, string? God, int Multiplier, int Played, long AwardedPoints)
{
    public const int ChargeTarget = 40;
    public const int V6ChargeTarget = 100;
    public const int LegacyChargeTarget = 40;
    public const int InitialSpins = 8;
    public const int LegacyInitialSpins = 15;
    public const int MaximumSpins = 30;
    public const int MultiplierCap = 100;
    public const int PromiseMultiplier = 8;
    public const int PowerInterval = 5;
    public static OlympusDivineState Empty => new(0, 0, 0, 0, null, 1, 0, 0);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static bool IsGod(string? god) => god is "zeus" or "poseidon" or "hades";
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? MathVersion { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public long FundingRemainderPoints { get; init; }
    [JsonIgnore]
    public string NextEngineVersion => Charge == 0 && Remaining == 0 ? GodsOfOlympusEngine.EngineVersion
        : MathVersion ?? OlympusTumbleRules.DivineEngineVersion;
    public static OlympusDivineState Advance(OlympusDivineState saved, long wagerPoints, OlympusTumbleOutcome tumble,
        string engineVersion)
    {
        if (!OlympusTumbleRules.SupportsDivineEngineVersion(engineVersion)) throw new ArgumentException("Unknown Council model.", nameof(engineVersion));
        var outcome = tumble.Divine ?? throw new ArgumentException("Council outcome required.", nameof(tumble));
        var award = outcome.FreeSpinsAwarded;
        if (outcome.Context.IsBonus)
        {
            var remaining = checked(saved.Remaining - 1 + award);
            return saved with { Remaining = remaining, WagerPoints = remaining > 0 ? saved.WagerPoints : 0,
                God = outcome.Context.God, Played = saved.Played + 1,
                Multiplier = tumble.Multiplier!.Value, AwardedPoints = checked(saved.AwardedPoints + tumble.TotalPoints) };
        }
        var charge = saved.Charge + 1;
        var funding = checked(saved.FundedWagerPoints + wagerPoints);
        var rules = OlympusCouncilRules.ForEngineVersion(engineVersion);
        var full = charge == rules.ChargeTarget;
        if (full) award = Math.Max(award, rules.InitialSpins);
        var preciseFunding = checked(funding + saved.FundingRemainderPoints);
        var shortCouncil = engineVersion is OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion;
        var fundedWager = !full ? wagerPoints : shortCouncil ? preciseFunding / charge
            : checked((long)Math.Round(funding / (decimal)charge, MidpointRounding.AwayFromZero));
        return new(full ? 0 : charge, full ? 0 : funding, award, award > 0 ? fundedWager : 0, null, 1, 0, 0)
        { MathVersion = engineVersion == OlympusTumbleRules.DivineEngineVersion ? null : engineVersion,
            FundingRemainderPoints = full && shortCouncil ? preciseFunding % charge : saved.FundingRemainderPoints };
    }
    public static OlympusDivineState Parse(string? json)
    {
        var state = json is null ? Empty : JsonSerializer.Deserialize<OlympusDivineState>(json, Json)
            ?? throw new InvalidOperationException("Invalid Olympian Council state.");
        Validate(state);
        return state;
    }
    public static string Serialize(OlympusDivineState state) { Validate(state); return JsonSerializer.Serialize(state, Json); }
    private static void Validate(OlympusDivineState state)
    {
        var maximumCharge = state.MathVersion == OlympusTumbleRules.QualifiedEngineVersion ? V6ChargeTarget : ChargeTarget;
        if (state.Charge < 0 || state.Charge >= maximumCharge || state.FundedWagerPoints < state.Charge * 2L ||
            state.FundedWagerPoints > state.Charge * 2000L || state.Remaining is < 0 or > MaximumSpins ||
            state.Multiplier is < 1 or > MultiplierCap || state.Played < 0 ||
            state.Played + state.Remaining > MaximumSpins || state.AwardedPoints < 0 ||
            state.God is not null && !IsGod(state.God) || state.Remaining > 0 && state.WagerPoints < 2 ||
            state.Remaining == 0 && state.WagerPoints != 0 || state.Played > 0 && state.God is null ||
            state.FundingRemainderPoints < 0 || state.FundingRemainderPoints >= ChargeTarget ||
            state.FundingRemainderPoints != 0 && state.MathVersion is not (OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion) ||
            state.MathVersion is not null && state.MathVersion is not (OlympusTumbleRules.QualifiedEngineVersion or OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion) ||
            state.MathVersion is null && state.Charge >= LegacyChargeTarget)
            throw new InvalidOperationException("Invalid Olympian Council state.");
        if (state.Remaining > 0) GodsOfOlympusEngine.ValidateWager(state.WagerPoints, isFreeSpin: true);
    }
}

public sealed record OlympusDivineContext(bool IsBonus, string? God, int MultiplierBefore,
    int SpinsPlayed, int SpinsRemaining, long PreviousAwardedPoints);
public sealed record OlympusGodPower(string God, IReadOnlyList<GridPosition> Positions,
    IReadOnlyList<IReadOnlyList<string>> Reels);
public sealed record OlympusDivineOutcome(OlympusDivineContext Context, OlympusGodPower? Power,
    int Scatters, int FreeSpinsAwarded, int CollectedMultiplier, long ClearGridPoints, long PromisePoints);
public sealed record OlympusCouncilRules(int ChargeTarget, int InitialSpins, int MaximumSpins,
    int MultiplierCap, int PromiseMultiplier, int PowerInterval)
{
    public static OlympusCouncilRules Current => new(OlympusDivineState.ChargeTarget, OlympusDivineState.InitialSpins,
        OlympusDivineState.MaximumSpins, OlympusDivineState.MultiplierCap, OlympusDivineState.PromiseMultiplier,
        OlympusDivineState.PowerInterval);
    public static OlympusCouncilRules For(OlympusDivineState state) => ForEngineVersion(state.NextEngineVersion);
    public static OlympusCouncilRules ForEngineVersion(string engineVersion) => engineVersion switch
    {
        OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion => Current,
        OlympusTumbleRules.QualifiedEngineVersion => Current with { ChargeTarget = OlympusDivineState.V6ChargeTarget, InitialSpins = OlympusDivineState.LegacyInitialSpins },
        OlympusTumbleRules.DivineEngineVersion => Current with { ChargeTarget = OlympusDivineState.LegacyChargeTarget, InitialSpins = OlympusDivineState.LegacyInitialSpins },
        _ => throw new ArgumentException("Unknown Council model.", nameof(engineVersion))
    };
}

public static class OlympusGodPowers
{
    private static readonly (int Count, int CumulativeWeight)[] TidalWildCounts = [(2,70),(3,88),(4,96),(5,99),(6,100)];
    private static readonly string[] ZeusUpgrades = ["8", "A", "J"];

    internal static string? HadesTarget(IEnumerable<string> symbols) => symbols
        .Where(symbol => symbol is not ("FREE" or "ACE") && !symbol.StartsWith('X'))
        .GroupBy(symbol => symbol).OrderByDescending(group => group.Count())
        .ThenBy(group => group.Key, StringComparer.Ordinal).FirstOrDefault()?.Key;

    public static OlympusGodPower? Apply(string[][] reels, OlympusDivineContext context, Func<int, int> next,
        string engineVersion = OlympusTumbleRules.PatronEngineVersion)
    {
        if (!context.IsBonus || context.SpinsPlayed % OlympusDivineState.PowerInterval != 0) return null;
        if (!OlympusDivineState.IsGod(context.God)) throw new ArgumentException("Choose an Olympian patron.");
        var changed = new List<GridPosition>();
        var eligible = Enumerable.Range(0, 6).SelectMany(reel => Enumerable.Range(0, 5)
            .Where(row => reels[reel][row] != "FREE" && !reels[reel][row].StartsWith('X'))
            .Select(row => new GridPosition(reel, row))).ToList();
        void Replace(GridPosition position, string symbol)
        {
            if (reels[position.Reel][position.Row] == symbol) return;
            reels[position.Reel][position.Row] = symbol; changed.Add(position);
        }
        if (context.God == "hades")
        {
            var target = HadesTarget(reels.SelectMany(reel => reel));
            if (target is not null)
            {
                var choices = eligible.Where(p => reels[p.Reel][p.Row] != target).ToList();
                for (var i = 0; i < 6 && choices.Count > 0; i++)
                { var index = next(choices.Count); Replace(choices[index], target); choices.RemoveAt(index); }
            }
        }
        else if (context.God == "poseidon" && engineVersion != OlympusTumbleRules.PatronEngineVersion)
        {
            for (var i = 0; i < 2 && eligible.Count > 0; i++)
            { var index = next(eligible.Count); Replace(eligible[index], "ACE"); eligible.RemoveAt(index); }
        }
        else if (context.God == "poseidon")
        {
            var draw = next(TidalWildCounts[^1].CumulativeWeight);
            if ((uint)draw >= (uint)TidalWildCounts[^1].CumulativeWeight)
                throw new InvalidOperationException("Invalid tidal surge draw.");
            var count = TidalWildCounts.First(value => draw < value.CumulativeWeight).Count;
            eligible.RemoveAll(position => reels[position.Reel][position.Row] == "ACE");
            for (var i = 0; i < count && eligible.Count > 0; i++)
            { var index = next(eligible.Count); Replace(eligible[index], "ACE"); eligible.RemoveAt(index); }
        }
        else
        {
            foreach (var position in eligible.Where(p => reels[p.Reel][p.Row] is "2" or "3"))
                Replace(position, engineVersion == OlympusTumbleRules.PatronEngineVersion
                    ? ZeusUpgrades[next(ZeusUpgrades.Length)] : new[] { "8", "A", "J", "ACE" }[next(4)]);
        }
        return new(context.God!, changed, reels.Select(column => (IReadOnlyList<string>)column.ToArray()).ToArray());
    }
}
