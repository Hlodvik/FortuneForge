namespace FortuneForge.NeonMath;

internal sealed record BookKey(string Name, bool IsCar = false, int Remaining = 0, int Multiplier = 1)
{
    public bool IsDisco => Remaining > 0;
    public static IEnumerable<BookKey> All =>
        new[] { new BookKey("base"), new BookKey("car", IsCar: true) }.Concat(
            from remaining in Enumerable.Range(1, 12)
            from multiplier in new[] { 1, 2, 3, 5 }
            select new BookKey($"disco-{remaining}-{multiplier}", Remaining: remaining, Multiplier: multiplier));
}

internal sealed record PayMass(long PayoutHundredths, int Weight);

internal sealed record NativeChoiceReturn(int Reel, long ImmediatePayout, int? RespinReel,
    IReadOnlyList<PayMass> Payouts)
{
    internal double ExpectedPayout => Payouts.Sum(mass => mass.PayoutHundredths * (double)mass.Weight) /
        Payouts.Sum(mass => mass.Weight);
}

internal sealed record BookCandidate(
    string Book, uint Seed, IReadOnlyList<int> Stops, string Fingerprint,
    bool CarAward, bool DiscoAward, int NextMultiplier,
    int? RespinReel, IReadOnlyList<PayMass> Payouts,
    bool NitroArmed = false, bool NitroExpanded = false, bool NitroChoice = false);
