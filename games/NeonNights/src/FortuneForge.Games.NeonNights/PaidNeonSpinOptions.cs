using System.Text.Json;
using System.Text.Json.Serialization;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.NeonNights;

public sealed record PaidNeonSpinOptions(bool IsDiscoPlay, int? DiscoMultiplier)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? MathVersion { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? DiscoSpinsRemaining { get; init; }

    private const string IsDiscoPlayWireName = "isNeonDiscoPlay";
    private const string DiscoMultiplierWireName = "neonDiscoMultiplier";
    private const string MathVersionWireName = "neonMathVersion";
    private const string DiscoSpinsRemainingWireName = "neonDiscoSpinsRemaining";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static PaidNeonSpinOptions Read(PaidSlotOutcomeRequest request)
    {
        PaidSlotOutcomeProtocol.ValidateRequest(
            request, NeonArcadeSlotDefinitions.GameId, IsDiscoPlayWireName, DiscoMultiplierWireName,
            MathVersionWireName, DiscoSpinsRemainingWireName);

        try
        {
            var isDiscoPlay = request.GameOptions.TryGetValue(IsDiscoPlayWireName, out var discoFlag)
                && discoFlag.Deserialize<bool>(Json);
            var multiplier = request.GameOptions.TryGetValue(DiscoMultiplierWireName, out var multiplierData)
                ? multiplierData.Deserialize<int?>(Json) : null;
            var mathVersion = request.GameOptions.TryGetValue(MathVersionWireName, out var versionData)
                ? versionData.Deserialize<string?>(Json) : null;
            var remaining = request.GameOptions.TryGetValue(DiscoSpinsRemainingWireName, out var remainingData)
                ? remainingData.Deserialize<int?>(Json) : null;
            if (mathVersion is not null && !NeonArcadeSlotDefinitions.IsSupportedMathVersion(mathVersion) ||
                remaining is not null && (!isDiscoPlay || remaining is < 1 or > NeonArcadeSlotDefinitions.DiscoPlaySpins) ||
                isDiscoPlay && NeonArcadeSlotDefinitions.UsesOutcomeBook(mathVersion) && remaining is null)
                throw new ArgumentException("The Neon admission math version or Disco state is invalid.", nameof(request));
            return new(isDiscoPlay, multiplier) { MathVersion = mathVersion, DiscoSpinsRemaining = remaining };
        }
        catch (JsonException error)
        {
            throw new ArgumentException("The Neon admission options are invalid.", nameof(request), error);
        }
    }

    public PaidSlotOutcomeRequest WriteTo(PaidSlotOutcomeRequest request)
    {
        var options = new Dictionary<string, JsonElement>(request.GameOptions, StringComparer.OrdinalIgnoreCase)
        {
            [IsDiscoPlayWireName] = JsonSerializer.SerializeToElement(IsDiscoPlay, Json),
            [DiscoMultiplierWireName] = JsonSerializer.SerializeToElement(DiscoMultiplier, Json)
        };
        if (MathVersion is not null) options[MathVersionWireName] = JsonSerializer.SerializeToElement(MathVersion, Json);
        else options.Remove(MathVersionWireName);
        if (DiscoSpinsRemaining is { } remaining)
            options[DiscoSpinsRemainingWireName] = JsonSerializer.SerializeToElement(remaining, Json);
        else options.Remove(DiscoSpinsRemainingWireName);
        return request with { GameOptions = options };
    }
}
