using System.Text.Json;
using FortuneForge.Games.NeonNights.Server;
using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.NeonNights.Tests;

public sealed class NeonPaidCompatibilityTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public void MissingNewOptionsKeepTheLegacyWireShapeWithoutMutatingTheRequest()
    {
        var request = Request();
        var options = new PaidNeonSpinOptions(false, null);
        var written = options.WriteTo(request);
        var wire = JsonSerializer.SerializeToElement(written, Json);
        Assert.Equal(options, PaidNeonSpinOptions.Read(written));
        Assert.Empty(request.GameOptions);
        Assert.Equal(2, written.GameOptions.Count);
        Assert.False(wire.GetProperty("isNeonDiscoPlay").GetBoolean());
        Assert.Equal(JsonValueKind.Null, wire.GetProperty("neonDiscoMultiplier").ValueKind);
        Assert.False(wire.TryGetProperty("neonMathVersion", out _));
        Assert.False(wire.TryGetProperty("neonDiscoSpinsRemaining", out _));
        Assert.False(wire.TryGetProperty("gameOptions", out _));
    }

    [Fact]
    public void ExplicitVersionAndDiscoStateRoundTripAndNullOptionsRemoveOnlyTheirOwnKeys()
    {
        var request = Request();
        var options = new PaidNeonSpinOptions(true, 3)
        {
            MathVersion = NeonArcadeSlotDefinitions.EngineVersion, DiscoSpinsRemaining = 7
        };
        var written = options.WriteTo(request);
        var wire = JsonSerializer.Serialize(written, Json);
        Assert.Equal(options, PaidNeonSpinOptions.Read(JsonSerializer.Deserialize<PaidSlotOutcomeRequest>(wire, Json)!));
        var cleared = new PaidNeonSpinOptions(false, null).WriteTo(written);
        Assert.False(cleared.GameOptions.ContainsKey("neonMathVersion"));
        Assert.False(cleared.GameOptions.ContainsKey("neonDiscoSpinsRemaining"));
        Assert.Equal(4, written.GameOptions.Count);
        Assert.Empty(request.GameOptions);
    }

    [Fact]
    public void ExtendedOptionsKeepWebJsonCaseAndQuotedNumberHandling()
    {
        var wire = JsonSerializer.Serialize(Request(), Json);
        wire = wire[..^1] + """ ,"IsNeonDiscoPlay":true,"NeonDiscoMultiplier":"3","NeonMathVersion":"neon-arcade-special-plays-v22","NeonDiscoSpinsRemaining":"7"}""";
        var options = PaidNeonSpinOptions.Read(JsonSerializer.Deserialize<PaidSlotOutcomeRequest>(wire, Json)!);
        Assert.True(options.IsDiscoPlay);
        Assert.Equal(3, options.DiscoMultiplier);
        Assert.Equal(7, options.DiscoSpinsRemaining);
        Assert.Equal(NeonArcadeSlotDefinitions.EngineVersion, options.MathVersion);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(13)]
    public void ExplicitCurrentDiscoRequiresAValidAdmittedRemainingCount(int? remaining)
    {
        var request = new PaidNeonSpinOptions(true, 1)
        {
            MathVersion = NeonArcadeSlotDefinitions.EngineVersion, DiscoSpinsRemaining = remaining
        }.WriteTo(Request());
        Assert.Throws<ArgumentException>(() => new NeonPaidSlotOutcomes(new UnusedRandom()).Resolve(request));
    }

    [Fact]
    public void NonDiscoCannotSmuggleASeparateDiscoCount()
    {
        var request = new PaidNeonSpinOptions(false, null)
        {
            MathVersion = NeonArcadeSlotDefinitions.EngineVersion, DiscoSpinsRemaining = 7
        }.WriteTo(Request());
        Assert.Throws<ArgumentException>(() => PaidNeonSpinOptions.Read(request));
    }

    [Theory]
    [InlineData("neon-arcade-special-plays-v19")]
    [InlineData("neon-arcade-special-plays-v999")]
    [InlineData("")]
    public void UnsupportedForwardedMathVersionsAreRejectedBeforeRandomness(string version)
    {
        var request = new PaidNeonSpinOptions(false, null) { MathVersion = version }.WriteTo(Request());
        Assert.Throws<ArgumentException>(() => new NeonPaidSlotOutcomes(new UnusedRandom()).Resolve(request));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("rows")]
    [InlineData("arcade-rows")]
    [InlineData("sync-paw")]
    public void CurrentAwardedPlayRequiresTheCurrentCarMode(string? featureMode)
    {
        var request = new PaidNeonSpinOptions(false, null) { MathVersion = NeonArcadeSlotDefinitions.EngineVersion }
            .WriteTo(Request() with { IsFreeSpin = true, FreeSpinFeatureMode = featureMode });
        Assert.Throws<ArgumentException>(() => new NeonPaidSlotOutcomes(new UnusedRandom()).Resolve(request));
    }

    [Theory]
    [InlineData(null, false, false)]
    [InlineData(null, true, false)]
    [InlineData(null, false, true)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, false, false)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, true, false)]
    [InlineData(NeonArcadeSlotDefinitions.PreviousFrequencyEngineVersion, false, true)]
    public void LegacyForwardingSelectsItsHistoricalBaseCarOrDiscoMath(string? admittedVersion, bool car, bool disco)
    {
        var version = admittedVersion ?? NeonArcadeSlotDefinitions.PreviousRareSpecialsEngineVersion;
        var definitions = new NeonDefinitionSource(version);
        var reelId = disco ? NeonDiscoDefinitions.ReelSetId : car
            ? NeonArcadeSlotDefinitions.PreviousCarReelSetId : NeonArcadeSlotDefinitions.BaseReelSetIdForEngine(version);
        var strips = definitions.GetReelSet(reelId)!;
        var rows = car ? 7 : 4;
        var stops = strips.Reels.Select(strip => Enumerable.Range(0, strip.Count).First(stop =>
            strip[stop] == (disco ? "2" : "3") &&
            Enumerable.Range(0, rows).All(row => strip[(stop + row) % strip.Count] != "NITRO"))).ToArray();
        var request = new PaidNeonSpinOptions(disco, disco ? 1 : null) { MathVersion = admittedVersion }
            .WriteTo(Request() with { IsFreeSpin = car, FreeSpinFeatureMode = car ? NeonArcadeBonus.PaidCarFeatureMode : null });
        var response = new NeonPaidSlotOutcomes(new StopsThenSeed(stops)).Resolve(request);
        var outcome = response.Outcome.Deserialize<NeonSpinOutcome>(Json)!;
        Assert.Equal(request.AdmissionId, response.AdmissionId);
        Assert.Equal(request.GameId, response.GameId);
        Assert.Equal("neon-nights", response.OutcomeKind);
        Assert.Equal(version, outcome.EngineAudit.EngineVersion);
        Assert.Equal(reelId, outcome.ReelSetId);
        Assert.Null(outcome.EngineAudit.OutcomeBook);
        Assert.Empty(NeonOutcomeReplay.Check(outcome, outcome.Payout));
    }

    [Theory]
    [Trait("Dependency", "QualifiedNativeBook")]
    [InlineData(1, 1)]
    [InlineData(7, 3)]
    [InlineData(12, 5)]
    public void ExplicitCurrentDiscoUsesTheAdmittedCountAndMultiplierBook(int remaining, int multiplier)
    {
        var request = new PaidNeonSpinOptions(true, multiplier)
        {
            MathVersion = NeonArcadeSlotDefinitions.EngineVersion, DiscoSpinsRemaining = remaining
        }.WriteTo(Request());
        var response = new NeonPaidSlotOutcomes(new FirstTicket()).Resolve(request);
        var outcome = response.Outcome.Deserialize<NeonSpinOutcome>(Json)!;
        Assert.Equal(NeonArcadeSlotDefinitions.EngineVersion, outcome.EngineAudit.EngineVersion);
        Assert.Equal(NeonOutcomeBookEvidence.KeyForState(false, true, remaining, multiplier), outcome.EngineAudit.OutcomeBook!.Key);
        Assert.Empty(NeonOutcomeReplay.Check(outcome, outcome.Payout));
    }

    private static PaidSlotOutcomeRequest Request() => new(Guid.NewGuid(), NeonArcadeSlotDefinitions.GameId,
        "neon-forwarded-admission", 150, false, false, 0, null, 0, null);

    private sealed class UnusedRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new InvalidOperationException("Invalid admission must not draw randomness.");
    }

    private sealed class FirstTicket : IGameRandomSource
    {
        public int Next(int maximumExclusive) => 0;
    }

    private sealed class StopsThenSeed(int[] stops) : IGameRandomSource
    {
        private readonly Random fallback = new(73);
        private int cursor;
        public int Next(int maximumExclusive) => cursor < stops.Length ? stops[cursor++] : fallback.Next(maximumExclusive);
    }
}
