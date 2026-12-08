namespace FortuneForge.Games.GodsOfOlympus;

/// <summary>Server-owned versioned tables. Earlier models remain frozen for replay.</summary>
internal sealed class OlympusQualifiedMath
{
    internal const decimal TargetRtp = .965m;
    internal const decimal HadesCommonSymbolBoost = 1.25m;
    internal static readonly (string Symbol, decimal Multiplier, int Weight)[] Paytable =
        [("2",1,0),("3",1,0),("4",1,0),("5",1,0),("6",1,0),("7",2,0),("8",3,0),("A",5,0),("J",10,0)];
    private static readonly int[] BaseWeights = [14,14,14,14,14,12,8,6,4];
    private static readonly int[] FrequentBaseWeights = [18,16,15,13,12,10,7,5,4];
    private static readonly int[] ZeusWeights = [1,1,16,16,16,16,14,12,8];
    private static readonly int[] OtherWeights = [12,12,12,12,12,12,11,10,7];
    private static readonly string[] Symbols = ["2","3","4","5","6","7","8","A","J","X2","X3","X5","X10","FREE"];
    private readonly int[] cumulative;
    internal (string Symbol, decimal Multiplier, int Weight)[] Awards { get; }
    internal int DrawDomain => cumulative[^1];
    private static readonly OlympusQualifiedMath Base = new(null, 100);
    private static readonly OlympusQualifiedMath FrequentBase = new(null, 500, true);
    private static readonly OlympusQualifiedMath Zeus = new("zeus", 74);
    private static readonly OlympusQualifiedMath Poseidon = new("poseidon", 1700);
    private static readonly OlympusQualifiedMath Hades = new("hades", 288);
    private static readonly OlympusQualifiedMath ShortZeus = new("zeus", 9);
    private static readonly OlympusQualifiedMath ShortPoseidon = new("poseidon", 1150);
    private static readonly OlympusQualifiedMath ShortHades = new("hades", 110);
    internal static OlympusQualifiedMath For(string? god, string version = OlympusTumbleRules.PatronEngineVersion) => (version, god) switch
    { (OlympusTumbleRules.PatronEngineVersion, null) => FrequentBase,
        (_, null) => Base,
        (OlympusTumbleRules.QualifiedEngineVersion, "zeus") => Zeus,
        (OlympusTumbleRules.QualifiedEngineVersion, "poseidon") => Poseidon,
        (OlympusTumbleRules.QualifiedEngineVersion, "hades") => Hades,
        (OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion, "zeus") => ShortZeus,
        (OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion, "poseidon") => ShortPoseidon,
        (OlympusTumbleRules.CouncilEngineVersion or OlympusTumbleRules.PatronEngineVersion, "hades") => ShortHades,
        _ => throw new ArgumentException("Unknown Olympian patron.", nameof(god)) };
    internal OlympusQualifiedMath(string? god, int multiplierUnitWeight, bool frequentBase = false)
    {
        if (multiplierUnitWeight < 0) throw new ArgumentOutOfRangeException(nameof(multiplierUnitWeight));
        if (frequentBase && god is not null) throw new ArgumentException("The frequent-hit profile is base-game only.");
        Awards = frequentBase ? Paytable.Select(rule => (rule.Symbol, rule.Multiplier * .5m, rule.Weight)).ToArray() : Paytable;
        var weights = frequentBase ? FrequentBaseWeights : god == "zeus" ? ZeusWeights : god is null ? BaseWeights : OtherWeights;
        var all = weights.Select(value => value * 10000).Concat(new[] {
            multiplierUnitWeight * 5, multiplierUnitWeight * 2, multiplierUnitWeight, multiplierUnitWeight, 10000 }).ToArray();
        cumulative = new int[all.Length];
        for (var index = 0; index < all.Length; index++) cumulative[index] = checked((index > 0 ? cumulative[index - 1] : 0) + all[index]);
    }
    internal string Draw(Func<int, int> next)
    {
        var draw = next(DrawDomain);
        if ((uint)draw >= (uint)DrawDomain) throw new InvalidOperationException("Invalid qualified draw.");
        for (var index = 0; index < cumulative.Length; index++) if (draw < cumulative[index]) return Symbols[index];
        throw new InvalidOperationException("Qualified pool is empty.");
    }
}
