using System.Text.Json;
using System.Text.Json.Nodes;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.GodsOfOlympus.Server;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Persistence;
using Xunit;
using Xunit.Abstractions;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusCouncilTests(ITestOutputHelper output)
{
    private const string Account = "isolated-council-player";
    private static ClassicSlotRoundState Empty => new(0, 0, null, 0, 0, 0,
        new[] { "sync", "rows", "paw", "rand" }.ToDictionary(track => track, _ => 0L),
        new[] { "sync", "rows", "paw", "rand" }.ToDictionary(track => track, _ => 0L));
    private static ClassicSlotRoundState With(OlympusDivineState state) => Empty with { NativeStateJson = OlympusDivineState.Serialize(state) };
    private static OlympusPreparedRound Prepare(ClassicSlotRoundState state, long wager, bool free, IGameRandomSource random, string? god = null) =>
        OlympusRoundPolicy.Prepare(Account, new("council-test-operation-001", wager, free, God: god), state, DateTime.UtcNow, null, random);

    [Fact]
    public void FortyPaidSparksFundTheActualAverageAndNeverUseOnlyTheLastBet()
    {
        var before = With(OlympusDivineState.Empty with { Charge = 39, FundedWagerPoints = 78 });
        var round = Prepare(before, 2000, false, new BalancedDraws());
        var after = OlympusDivineState.Parse(round.Progress.After.NativeStateJson);
        Assert.Equal(15, after.Remaining);
        Assert.Equal(52, after.WagerPoints);
        Assert.Equal(0, after.Charge);
        Assert.Equal(0, after.FundedWagerPoints);
        Assert.Equal(50_000, round.WagerCents);
        Assert.Equal(15, OlympusSpinResponse.Capture(round).FreeSpinsAwarded);
        Assert.Throws<OlympusFreeSpinsRequiredException>(() => Prepare(round.Progress.After, 52, false, new BalancedDraws()));
        Assert.Throws<OlympusFreeWagerLockedException>(() => Prepare(round.Progress.After, 54, true, new BalancedDraws(), "zeus"));
        Assert.Throws<ArgumentException>(() => Prepare(round.Progress.After, 52, true, new BalancedDraws()));
        var oddAward = Prepare(before, 42, false, new BalancedDraws());
        Assert.Equal(3, OlympusDivineState.Parse(oddAward.Progress.After.NativeStateJson).WagerPoints);
        var oddBonus = Prepare(oddAward.Progress.After, 3, true, new BalancedDraws(), "poseidon");
        Assert.Equal(3, oddBonus.Engine.Tumble!.WagerPoints);
        Assert.Equal(0, oddBonus.WagerCents);
    }

    [Fact]
    public void ScatterBonusPreservesFundedSparksAndRetriggersWithinTheThirtySpinLimit()
    {
        var before = With(OlympusDivineState.Empty with { Charge = 12, FundedWagerPoints = 144 });
        var paid = Prepare(before, 12, false, new BalancedDraws(scatters: 4));
        var award = OlympusDivineState.Parse(paid.Progress.After.NativeStateJson);
        Assert.Equal(15, award.Remaining);
        Assert.Equal(13, award.Charge);
        Assert.Equal(156, award.FundedWagerPoints);
        var last = With(award with { God = "poseidon", Played = 29, Remaining = 1 });
        var capped = Prepare(last, 12, true, new BalancedDraws(scatters: 3));
        Assert.Equal(0, capped.Engine.Tumble!.Outcome.Divine!.FreeSpinsAwarded);
        Assert.Equal(0, OlympusDivineState.Parse(capped.Progress.After.NativeStateJson).Remaining);
        var extend = With(award with { God = "poseidon", Played = 14, Remaining = 1 });
        var extended = Prepare(extend, 12, true, new BalancedDraws(scatters: 3));
        Assert.Equal(5, OlympusDivineState.Parse(extended.Progress.After.NativeStateJson).Remaining);
        Assert.Equal(0, extended.Engine.Tumble!.Outcome.Divine!.PromisePoints);
    }

    [Fact]
    public void LastBonusSpinSettlesOnlyTheMissingPartOfTheEightTimesPromise()
    {
        var before = With(new(9, 108, 1, 12, "poseidon", 7, 14, 24));
        var round = Prepare(before, 12, true, new BalancedDraws());
        var after = OlympusDivineState.Parse(round.Progress.After.NativeStateJson);
        Assert.Equal(0, round.WagerCents);
        Assert.False(round.SpendsLegacy);
        Assert.Equal(72, round.Engine.Tumble!.Outcome.Divine!.PromisePoints);
        Assert.Equal(1800, round.PayoutCents);
        Assert.Equal(96, after.AwardedPoints);
        Assert.Equal(9, after.Charge);
        Assert.Equal(108, after.FundedWagerPoints);
        Assert.Equal(0, after.Remaining);
        Assert.Null(round.Progress.After.Carry);
        Assert.Throws<OlympusFreeSpinsUnavailableException>(() => Prepare(round.Progress.After, 12, true, new BalancedDraws()));
    }

    [Theory]
    [InlineData("zeus")]
    [InlineData("poseidon")]
    [InlineData("hades")]
    public void PatronPowersReplayWithLockedChoiceMultiplierAndSignedAward(string god)
    {
        var before = With(new(0, 0, 15, 12, null, 1, 0, 0));
        var round = Prepare(before, 12, true, new SeededDraws(2781), god);
        var outcome = round.Engine.Tumble!.Outcome;
        Assert.Equal(god, outcome.Divine!.Power!.God);
        Assert.NotEmpty(outcome.Divine.Power.Positions);
        Assert.Equal(god, OlympusDivineState.Parse(round.Progress.After.NativeStateJson).God);
        Assert.Equal(Math.Min(100, 1 + outcome.Divine.CollectedMultiplier), outcome.Multiplier);
        Assert.Throws<ArgumentException>(() => Prepare(round.Progress.After, 12, true, new BalancedDraws(), god == "zeus" ? "hades" : "zeus"));
        var report = Report(round);
        using var proof = JsonDocument.Parse(report.Round.Audit.PayloadJson);
        Assert.Empty(OlympusSpinEvidence.InspectNative(report.Round.Audit.Summary, proof.RootElement, proof.RootElement.GetProperty("data")));
        var tampered = JsonNode.Parse(proof.RootElement.GetRawText())!;
        tampered["data"]!["result"]!["olympusTumble"]!["divine"]!["power"]!["god"] = "invalid";
        var changed = JsonSerializer.SerializeToElement(tampered);
        Assert.Single(OlympusSpinEvidence.InspectNative(report.Round.Audit.Summary, changed, changed.GetProperty("data")));
        var next = Prepare(round.Progress.After, 12, true, new BalancedDraws());
        Assert.Null(next.Engine.Tumble!.Outcome.Divine!.Power);
        Assert.Equal(outcome.Multiplier, next.Engine.Tumble.Outcome.Divine.Context.MultiplierBefore);
    }

    [Fact]
    public void NativeBonusStateRoundTripsAndRejectsInflatedFundingOrInvalidPatrons()
    {
        var original = With(new(19, 228, 8, 12, "zeus", 15, 7, 123));
        var restored = OlympusRoundStateCodec.Storage.Decode(OlympusRoundStateCodec.Storage.Write(original), 0);
        Assert.True(original.Matches(restored));
        Assert.Throws<InvalidOperationException>(() => OlympusDivineState.Serialize(OlympusDivineState.Empty with { FundedWagerPoints = 999 }));
        Assert.Throws<InvalidOperationException>(() => OlympusDivineState.Serialize(new(0, 0, 31, 12, "zeus", 1, 0, 0)));
        Assert.Throws<ArgumentException>(() => Prepare(Empty, 12, false, new BalancedDraws(), "zeus"));
    }

    [Theory]
    [InlineData("zeus", 12)]
    [InlineData("poseidon", 12)]
    [InlineData("hades", 12)]
    public void CompleteRandomSessionsPreserveFundingAndEveryCouncilPromise(string god, long wager)
    {
        var state = Empty;
        var random = new SeededDraws(73182);
        var paidSpins = 0;
        var bonusSpins = 0;
        var councils = 0;
        var paidPoints = 0L;
        var bonusPoints = 0L;
        while (paidSpins < 5000 || OlympusDivineState.Parse(state.NativeStateJson).Remaining > 0)
        {
            var divine = OlympusDivineState.Parse(state.NativeStateJson);
            var free = divine.Remaining > 0;
            var round = Prepare(state, free ? divine.WagerPoints : wager, free, random, free && divine.God is null ? god : null);
            state = round.Progress.After;
            var after = OlympusDivineState.Parse(state.NativeStateJson);
            if (free)
            {
                bonusSpins++;
                bonusPoints += round.Engine.Tumble!.Outcome.TotalPoints;
                Assert.Equal(0, round.WagerCents);
                if (after.Remaining == 0)
                {
                    councils++;
                    Assert.True(after.AwardedPoints >= divine.WagerPoints * OlympusDivineState.PromiseMultiplier);
                }
            }
            else { paidSpins++; paidPoints += round.Engine.Tumble!.Outcome.TotalPoints; }
            Assert.InRange(after.Multiplier, 1, OlympusDivineState.MultiplierCap);
        }
        output.WriteLine(JsonSerializer.Serialize(new { god, wager, paidSpins, bonusSpins, councils,
            paidReturnPercent = 100m * paidPoints / (paidSpins * wager),
            bonusReturnPerSpinPercent = 100m * bonusPoints / (bonusSpins * wager),
            combinedReturnPercent = 100m * (paidPoints + bonusPoints) / (paidSpins * wager) }));
        Assert.True(councils >= paidSpins / OlympusDivineState.ChargeTarget);
    }

    internal static OlympusSpinReporting Report(OlympusPreparedRound round)
    {
        const long balance = 1_000_000;
        var id = round.SpinId.ToString("N");
        var wallet = new GameWalletSettlementReceipt(GameWalletSettlementIdentity.CreateId(GodsOfOlympusEngine.GameId, round.AccountId, id),
            round.WagerCents > 0 ? $"{id}-wager" : null, round.PayoutCents > 0 ? $"{id}-payout" : null,
            balance, balance - round.WagerCents, balance - round.WagerCents + round.PayoutCents,
            DateTimeOffset.UtcNow, false, false, LegacyFreeGamesRemaining: 0);
        var settled = new OlympusRoundResult(OlympusRoundStateReply.From(round.Progress.After), wallet) { Round = round };
        return OlympusSpinReport.Capture(round, settled, DateTime.UtcNow);
    }

    private sealed class SeededDraws(int seed) : IGameRandomSource
    {
        private readonly Random random = new(seed);
        public int Next(int maximumExclusive) => random.Next(maximumExclusive);
    }
    private sealed class BalancedDraws(int scatters = 0) : IGameRandomSource
    {
        private int offset;
        private static readonly int[] Symbols = [0, 1700, 3400, 5100, 6600, 7700, 8500, 9100, 9600];
        public int Next(int maximumExclusive)
        {
            if (maximumExclusive != 10136) return 0;
            var index = offset++;
            return index < scatters ? 10036 : Symbols[(index - scatters) % Symbols.Length];
        }
    }
}
