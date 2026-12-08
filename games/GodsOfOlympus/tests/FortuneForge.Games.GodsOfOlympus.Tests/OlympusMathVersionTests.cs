using FortuneForge.Games.GodsOfOlympus.Server;
using System.Text.Json;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Persistence;
using Xunit;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusMathVersionTests
{
    [Fact]
    public void MixedWagersCannotRoundUpMoreFundingThanWasPaid()
    {
        var before = State(OlympusDivineState.Empty with { Charge = 39, FundedWagerPoints = 96,
            MathVersion = OlympusTumbleRules.CouncilEngineVersion });
        var first = Prepare(before, 4, false, new ScatterDraws(0));
        var saved = OlympusDivineState.Parse(first.Progress.After.NativeStateJson);
        Assert.Equal(2, saved.WagerPoints); // A 2.5-point average must not become a 3-point bonus.
        Assert.Equal(20, saved.FundingRemainderPoints);
        OlympusRoundPolicy.Validate(first);
        var nextMeter = State(saved with { Charge = 39, FundedWagerPoints = 96, Remaining = 0, WagerPoints = 0 });
        var second = Prepare(nextMeter, 4, false, new ScatterDraws(0));
        var after = OlympusDivineState.Parse(second.Progress.After.NativeStateJson);
        Assert.Equal(3, after.WagerPoints);
        Assert.Equal(0, after.FundingRemainderPoints);
        Assert.Equal(200, (saved.WagerPoints + after.WagerPoints) * 40 + after.FundingRemainderPoints);
        OlympusRoundPolicy.Validate(second);
        Assert.Throws<InvalidOperationException>(() => OlympusDivineState.Serialize(after with { FundingRemainderPoints = 40 }));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(39)]
    public void V7FundedMetersKeepTheirModelWhileEmptyBoundariesStartV8(int priorCharge)
    {
        var before = State(OlympusDivineState.Empty with { Charge = priorCharge, FundedWagerPoints = priorCharge * 12,
            MathVersion = OlympusTumbleRules.CouncilEngineVersion });
        var round = Prepare(before, 12, false, new ScatterDraws(priorCharge == 0 ? 4 : 0));
        var saved = OlympusDivineState.Parse(round.Progress.After.NativeStateJson);
        Assert.Equal(priorCharge == 0 ? OlympusTumbleRules.PatronEngineVersion : OlympusTumbleRules.CouncilEngineVersion,
            round.Engine.Tumble!.EngineVersion);
        Assert.Equal(8, saved.Remaining);
        Assert.Equal(12, saved.WagerPoints);
        Assert.Equal(8, OlympusSpinResponse.Capture(round).FreeSpinsAwarded);
        Assert.Equal(priorCharge == 39 ? 0 : 1, saved.Charge);
        Assert.Equal(40, OlympusSpinResponse.Capture(round).CouncilRules!.ChargeTarget);
        OlympusRoundPolicy.Validate(round);
    }

    [Theory]
    [InlineData("zeus")]
    [InlineData("poseidon")]
    [InlineData("hades")]
    public void EightSpinCouncilUsesPowersOnFirstAndSixthSpinsAndKeepsThePromise(string god)
    {
        var state = State(new(0, 0, 8, 12, null, 1, 0, 0) { MathVersion = OlympusTumbleRules.PatronEngineVersion });
        var random = new SeededDraws(59821);
        for (var spin = 0; spin < 8; spin++)
        {
            var round = Prepare(state, 12, true, random, spin == 0 ? god : null);
            Assert.Equal(spin is 0 or 5, round.Engine.Tumble!.Outcome.Divine!.Power is not null);
            state = round.Progress.After;
            OlympusRoundPolicy.Validate(round);
        }
        while (OlympusDivineState.Parse(state.NativeStateJson).Remaining > 0)
            state = Prepare(state, 12, true, random).Progress.After;
        Assert.True(OlympusDivineState.Parse(state.NativeStateJson).AwardedPoints >= 12 * OlympusDivineState.PromiseMultiplier);
    }

    [Theory]
    [InlineData(OlympusTumbleRules.DivineEngineVersion, 15)]
    [InlineData(OlympusTumbleRules.CouncilEngineVersion, 8)]
    public void ExistingFundedMeterAndBonusFinishOnTheirModelBeforeCurrentPlay(string version, int initialSpins)
    {
        var before = State(OlympusDivineState.Empty with { Charge = 39, FundedWagerPoints = 468,
            MathVersion = version == OlympusTumbleRules.DivineEngineVersion ? null : version });
        Assert.Equal(40, OlympusRoundStateReply.From(before).CouncilRules.ChargeTarget);
        var random = new SeededDraws(62491);
        var funded = Prepare(before, 12, false, random);
        Assert.Equal(version, funded.Engine.Tumble!.EngineVersion);
        var state = funded.Progress.After;
        Assert.Equal(initialSpins, OlympusDivineState.Parse(state.NativeStateJson).Remaining);
        if (version == OlympusTumbleRules.DivineEngineVersion) Assert.DoesNotContain("mathVersion", state.NativeStateJson!);
        while (OlympusDivineState.Parse(state.NativeStateJson).Remaining > 0)
        {
            var saved = OlympusDivineState.Parse(state.NativeStateJson);
            var round = Prepare(state, saved.WagerPoints, true, random, saved.God is null ? "poseidon" : null);
            Assert.Equal(version, round.Engine.Tumble!.EngineVersion);
            OlympusRoundPolicy.Validate(round);
            Assert.Equal(40, OlympusSpinResponse.Capture(round).CouncilRules!.ChargeTarget);
            var report = OlympusCouncilTests.Report(round);
            using var proof = JsonDocument.Parse(report.Round.Audit.PayloadJson);
            Assert.Empty(OlympusSpinEvidence.InspectNative(report.Round.Audit.Summary, proof.RootElement, proof.RootElement.GetProperty("data")));
            state = round.Progress.After;
        }
        Assert.Equal(40, OlympusRoundStateReply.From(state).CouncilRules.ChargeTarget);
        Assert.Equal(8, OlympusRoundStateReply.From(state).CouncilRules.InitialSpins);
        var next = Prepare(state, 12, false, random);
        Assert.Equal(OlympusTumbleRules.PatronEngineVersion, next.Engine.Tumble!.EngineVersion);
        Assert.Equal(OlympusTumbleRules.PatronEngineVersion, OlympusDivineState.Parse(next.Progress.After.NativeStateJson).MathVersion);
        OlympusRoundPolicy.Validate(funded); // Still valid after the new model becomes current.
    }

    [Fact]
    public void V6FundsOneHundredSpinsAndKeepsTheActualAverageWager()
    {
        var before = State(OlympusDivineState.Empty with { Charge = 99, FundedWagerPoints = 198,
            MathVersion = OlympusTumbleRules.QualifiedEngineVersion });
        var round = Prepare(before, 2000, false, new SeededDraws(77319));
        var saved = OlympusDivineState.Parse(round.Progress.After.NativeStateJson);
        Assert.Equal(0, saved.Charge);
        Assert.Equal(0, saved.FundedWagerPoints);
        Assert.Equal(15, saved.Remaining);
        Assert.Equal(22, saved.WagerPoints);
        Assert.Equal(OlympusTumbleRules.QualifiedEngineVersion, saved.NextEngineVersion);
        OlympusRoundPolicy.Validate(round);
    }

    [Theory]
    [InlineData("zeus", OlympusTumbleRules.QualifiedEngineVersion)]
    [InlineData("poseidon", OlympusTumbleRules.QualifiedEngineVersion)]
    [InlineData("hades", OlympusTumbleRules.QualifiedEngineVersion)]
    public void ReturnScalesExactlyAcrossMinimumMaximumAndOddFundedWagers(string god, string version)
    {
        var baseline = Cycles(2, god, version);
        foreach (var wager in new long[] { 3, 12, 100, 101, 2000 }) Assert.Equal(baseline, Cycles(wager, god, version));
    }

    [Theory]
    [InlineData("zeus")]
    [InlineData("poseidon")]
    public void HalfPointBaseAwardsScaleExactlyAcrossEvenPaidStakes(string god)
    {
        var baseline = Cycles(2, god, OlympusTumbleRules.PatronEngineVersion);
        foreach (var wager in new long[] { 4, 12, 100, 2000 })
            Assert.Equal(baseline, Cycles(wager, god, OlympusTumbleRules.PatronEngineVersion));
    }

    [Fact]
    public void HadesBoostScalesExactlyWhenItsQuarterPointAwardsAreWholePoints()
    {
        var baseline = Cycles(4, "hades", OlympusTumbleRules.PatronEngineVersion);
        foreach (var wager in new long[] { 8, 12, 100, 2000 })
            Assert.Equal(baseline, Cycles(wager, "hades", OlympusTumbleRules.PatronEngineVersion));
    }

    [Fact]
    public void V5RecordedOutcomesReplayWithoutV6WeightsOrStateFields()
    {
        var engine = new GodsOfOlympusEngine(new SeededDraws(73182));
        var outcome = engine.SpinTumble(12, engineVersion: OlympusTumbleRules.DivineEngineVersion);
        OlympusSpinEvidence.Validate(new(outcome, null, null, DateTime.UtcNow), "math-history-player");
        var saved = OlympusDivineState.Advance(OlympusDivineState.Empty, 12, outcome.Outcome, outcome.EngineVersion);
        Assert.DoesNotContain("mathVersion", OlympusDivineState.Serialize(saved));
        var corrupted = outcome with { EngineVersion = OlympusTumbleRules.QualifiedEngineVersion };
        Assert.Throws<InvalidOperationException>(() => OlympusSpinEvidence.Validate(new(corrupted, null, null, DateTime.UtcNow), "math-history-player"));
        Assert.Throws<InvalidOperationException>(() => OlympusDivineState.Parse("{\"charge\":0,\"fundedWagerPoints\":0,\"remaining\":0,\"wagerPoints\":0,\"god\":null,\"multiplier\":1,\"played\":0,\"awardedPoints\":0,\"mathVersion\":\"unrecognized\"}"));
    }

    private static decimal[] Cycles(long wager, string god, string version)
    {
        var random = new SeededDraws(823721);
        var state = OlympusDivineState.Empty;
        var totals = new decimal[1000];
        for (var paid = 0; paid < totals.Length; paid++)
        {
            var outcome = OlympusTumbleRules.Resolve(version, wager, false, random.Next, new(false, null, 1, 0, 0, 0));
            state = OlympusDivineState.Advance(state, wager, outcome, version);
            var total = outcome.TotalPoints;
            while (state.Remaining > 0)
            {
                outcome = OlympusTumbleRules.Resolve(version, state.WagerPoints, false, random.Next,
                    new(true, state.God ?? god, state.Multiplier, state.Played, state.Remaining, state.AwardedPoints));
                total += outcome.TotalPoints;
                state = OlympusDivineState.Advance(state, wager, outcome, version);
            }
            totals[paid] = total / (decimal)wager;
        }
        return totals;
    }

    private static ClassicSlotRoundState State(OlympusDivineState state) => new(0, 0, null, 0, 0, 0,
        new[] { "sync", "rows", "paw", "rand" }.ToDictionary(key => key, _ => 0L),
        new[] { "sync", "rows", "paw", "rand" }.ToDictionary(key => key, _ => 0L))
        { NativeStateJson = OlympusDivineState.Serialize(state) };
    private static OlympusPreparedRound Prepare(ClassicSlotRoundState state, long wager, bool free, IGameRandomSource random, string? god = null) =>
        OlympusRoundPolicy.Prepare("math-version-player", new("math-version-operation-001", wager, free, God: god), state, DateTime.UtcNow, null, random);
    private sealed class SeededDraws(int seed) : IGameRandomSource
    {
        private readonly Random random = new(seed);
        public int Next(int maximumExclusive) => random.Next(maximumExclusive);
    }
    private sealed class ScatterDraws(int scatters) : IGameRandomSource
    {
        private int offset;
        private static readonly int[] Balanced = [0, 140000, 280000, 420000, 560000, 700000, 820000, 900000, 960000];
        public int Next(int maximumExclusive) => offset++ < scatters ? maximumExclusive - 1 : Balanced[(offset - scatters - 1) % Balanced.Length];
    }
}
