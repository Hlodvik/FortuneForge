using System.Text.Json;
using FortuneForge.Games.NeonNights.Server;
using Xunit;

namespace FortuneForge.Games.NeonNights.Tests;

public sealed class NeonFeatureMathVersionTests
{
    [Fact]
    public void LegacyFeatureSnapshotsOmitNewMetadataAndResolveToVersion20()
    {
        const string awardedJson = """{"Remaining":2,"LockedWagerPoints":150,"FeatureMode":"car-rows"}""";
        const string discoJson = """{"SpinsRemaining":2,"LockedWagerPoints":150,"Multiplier":1,"WinPoints":0}""";
        const string carJson = """{"RoundId":"old-round","WinPoints":0,"OfferSpinId":null,"OfferJson":null,"HasActiveAdmission":false}""";
        var awarded = JsonSerializer.Deserialize<NeonAwardedPlayState>(awardedJson)!;
        var disco = JsonSerializer.Deserialize<NeonDiscoRoundState>(discoJson);
        var car = JsonSerializer.Deserialize<NeonCarRoundState>(carJson)!;

        Assert.Null(awarded.MathVersion);
        Assert.Null(disco.MathVersion);
        Assert.Equal(awardedJson, JsonSerializer.Serialize(awarded));
        Assert.Equal(discoJson, JsonSerializer.Serialize(disco));
        Assert.Null(car.MathVersion);
        Assert.Equal(carJson, JsonSerializer.Serialize(car));
        Assert.Equal(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion,
            NeonPlayPolicy.NextMathVersion(awarded, disco));
        Assert.Equal(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion,
            NeonPlayPolicy.NextMathVersion(new(0, null, null), disco));
    }

    [Fact]
    public void QueuedFeaturesKeepIndependentVersionsAndCarTakesPrecedence()
    {
        var awarded = new NeonAwardedPlayState(1, 150, NeonArcadeBonus.PaidCarFeatureMode)
        {
            MathVersion = NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion
        };
        var disco = NeonDiscoRoundState.Grant(150, NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion);
        Assert.Equal(awarded.MathVersion, NeonPlayPolicy.NextMathVersion(awarded, disco));
        Assert.Equal(disco.MathVersion, NeonPlayPolicy.NextMathVersion(awarded with { Remaining = 0 }, disco));
        Assert.Equal(NeonArcadeSlotDefinitions.EngineVersion,
            NeonPlayPolicy.NextMathVersion(new(0, null, null), NeonDiscoRoundState.Inactive));
    }

    [Fact]
    public void CarRetriggersPreserveTheExistingBankAndFreshAwardsPinTheirOrigin()
    {
        var evidence = NeonArcadeBonus.Apply(new(0, []), [["6"]]).Evidence;
        var existing = NeonPlayPolicy.AdvanceAwardedPlays(2, true, NeonArcadeBonus.PaidCarFeatureMode, 7,
            150, evidence, NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Equal(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, existing.MathVersion);
        var legacy = NeonPlayPolicy.AdvanceAwardedPlays(2, true, NeonArcadeBonus.PaidCarFeatureMode, 7,
            150, evidence, null, NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Equal(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion, legacy.MathVersion);
        var fresh = NeonPlayPolicy.AdvanceAwardedPlays(0, false, null, 7,
            150, evidence, null, NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Equal(NeonArcadeSlotDefinitions.EngineVersion, fresh.MathVersion);
        var completed = NeonPlayPolicy.AdvanceAwardedPlays(0, true, existing.FeatureMode, 0,
            150, null, existing.MathVersion, NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Null(completed.MathVersion);
    }

    [Fact]
    public void DiscoRetriggersKeepTheQueuedVersionAndNewRoundsPinTheirOrigin()
    {
        var evidence = NeonArcadeBonus.Apply(new(0, []), [["POWER"]]).Evidence;
        var queued = new NeonDiscoRoundState(4, 150, 3, 500);
        var retriggered = queued.Settle(false, 150, 0, null, evidence, NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Equal(NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion, retriggered.MathVersion);
        Assert.Equal(500, retriggered.WinPoints);
        var fresh = NeonDiscoRoundState.Inactive.Settle(false, 150, 0, null, evidence,
            NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Equal(NeonArcadeSlotDefinitions.EngineVersion, fresh.MathVersion);
        var fields = new Dictionary<string, object>();
        fresh.WriteGuard(fields);
        Assert.Equal(fresh, NeonDiscoRoundState.Read(
            field => fields.TryGetValue(field, out var value) && value is not string ? Convert.ToInt64(value) : null,
            field => fields.TryGetValue(field, out var value) ? value as string : null));
        var completed = (fresh with { SpinsRemaining = 1 }).Settle(true, 150, 0, null, null,
            NeonArcadeSlotDefinitions.EngineVersion);
        Assert.Null(completed.MathVersion);
    }

    [Fact]
    public void HistoricalRepliesDoNotGainVersionFieldsWhenDeserialized()
    {
        var state = JsonSerializer.Deserialize<NeonRoundStateReply>("{}")!;
        var spin = JsonSerializer.Deserialize<NeonSpinReply>("{}")!;
        using var stateJson = JsonDocument.Parse(JsonSerializer.Serialize(state));
        using var spinJson = JsonDocument.Parse(JsonSerializer.Serialize(spin));
        Assert.False(stateJson.RootElement.TryGetProperty("MathVersion", out _));
        Assert.False(spinJson.RootElement.TryGetProperty("MathVersion", out _));
        Assert.False(spinJson.RootElement.TryGetProperty("NextMathVersion", out _));
    }
}
