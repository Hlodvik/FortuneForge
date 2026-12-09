using System.Text.Json;

namespace FortuneForge.Games.NeonNights;

internal static class NeonPayoutSchedule
{
    private static readonly JsonElement Schedule = Load("v22");
    private static readonly JsonElement FrequencySchedule = Load("v21");
    private static readonly JsonElement RareSpecialsSchedule = Load("v20");
    private static readonly JsonElement PreviousSchedule = Load("v15");

    internal static decimal BaseLineScale => Schedule.GetProperty("base").GetDecimal();
    internal static decimal CarLineScale => Schedule.GetProperty("car").GetDecimal();
    internal static decimal PreviousFrequencyBaseLineScale => FrequencySchedule.GetProperty("base").GetDecimal();
    internal static decimal PreviousFrequencyCarLineScale => FrequencySchedule.GetProperty("car").GetDecimal();
    internal static decimal PreviousRareSpecialsBaseLineScale => RareSpecialsSchedule.GetProperty("base").GetDecimal();
    internal static long SevenPatternMultiplier => Schedule.GetProperty("sevenPatternMultiplier").GetInt64();
    internal static decimal ReturnQuantum => Schedule.GetProperty("returnQuantum").GetDecimal();
    internal static int JackpotAwardId => Schedule.GetProperty("jackpot").GetProperty("awardId").GetInt32();
    internal static long JackpotMultiplier => Schedule.GetProperty("jackpot").GetProperty("multiplier").GetInt64();
    internal static JsonElement ProfileTarget => Schedule.GetProperty("profileTarget");
    internal static decimal PreviousCarLineScale => PreviousSchedule.GetProperty("car").GetDecimal();
    internal static decimal PreviousRareSpecialsCarLineScale => RareSpecialsSchedule.GetProperty("car").GetDecimal();
    internal static decimal MinimumCombinedRtp => Schedule.GetProperty("combinedRtpTarget").GetProperty("minimum").GetDecimal();
    internal static decimal MaximumCombinedRtp => Schedule.GetProperty("combinedRtpTarget").GetProperty("maximum").GetDecimal();
    internal static long DiscoFourSymbolAward(string symbolId) =>
        Schedule.GetProperty("discoFourSymbolAwards").GetProperty(symbolId).GetInt64();

    private static JsonElement Load(string version)
    {
        using var source = typeof(NeonPayoutSchedule).Assembly
            .GetManifestResourceStream($"NeonNights.PayoutSchedule.{version}.json")
            ?? throw new InvalidOperationException("The Neon Nights payout schedule is missing.");
        using var schedule = JsonDocument.Parse(source);
        return schedule.RootElement.Clone();
    }
}
