using System.Text.Json;
using System.Text.Json.Nodes;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.OceanOdyssey.Server;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Persistence;
using Xunit;

namespace FortuneForge.Games.OceanOdyssey.Tests;

public sealed class PrismfallRoundTests
{
    private const string Player = "prismfall-audit-test";
    private static readonly JsonSerializerOptions Json = RoundAuditCapture.Json;

    [Fact]
    public void AFullRespinChainProducesOneChargeAndOneVerifiableSettlement()
    {
        var round = Prepare();
        var spin = Assert.IsType<PrismfallSpin>(round.Prismfall);
        Assert.Equal(4, spin.Outcome.Steps.Length);
        Assert.Equal(3, spin.Outcome.Steps[^1].Held.Length);
        Assert.Equal(spin.Outcome.Steps.SelectMany(step => step.Wins).Sum(win => win.AwardPoints), round.PayoutCents);
        Assert.Equal(100, round.WagerCents);
        Assert.Same(round.Before, round.After);
        var saved = JsonSerializer.Serialize(round, Json);
        var recovered = JsonSerializer.Deserialize<OceanOdysseyPreparedRound>(saved, Json)!;
        Assert.Equal(saved, JsonSerializer.Serialize(recovered, Json));
        PrismfallRoundPolicy.Validate(recovered);

        var result = Settle(recovered);
        var response = JsonSerializer.SerializeToElement(PrismfallSpinResponse.From(result), Json);
        Assert.Equal(4, response.GetProperty("steps").GetArrayLength());
        Assert.Equal(spin.Outcome.AwardPoints, response.GetProperty("awardPoints").GetInt64());
        Assert.Equal(100, response.GetProperty("chargedWagerCents").GetInt64());
        Assert.False(response.TryGetProperty("draws", out _));
        Assert.False(response.TryGetProperty("accountId", out _));
        var report = PrismfallReport.Capture(recovered, result, result.Wallet.SettledAtUtc.UtcDateTime);
        Assert.Empty(report.GameplayWitnesses);
        Assert.Equal(round.PayoutCents, Assert.Single(report.Round.Audit.Summary.Participants).PayoutCents);
        var data = JsonNode.Parse(report.Round.Audit.PayloadJson)!["data"]!.AsObject();
        var summary = report.Round.Audit.Summary;
        Assert.True(OceanOdysseySpinEvidence.IsNative(JsonSerializer.SerializeToElement(data)));
        Assert.Empty(OceanOdysseySpinEvidence.InspectNative(summary, JsonSerializer.SerializeToElement(data)));
        data["result"]!["awardPoints"] = spin.Outcome.AwardPoints + 1;
        AssertMismatch();
        data["result"]!["awardPoints"] = spin.Outcome.AwardPoints;
        data["wallet"]!["balanceAfterCents"] = result.Wallet.BalanceAfterCents + 1;
        AssertMismatch();
        data["wallet"]!["balanceAfterCents"] = result.Wallet.BalanceAfterCents;
        data["prismfall"]!["prismfall"]!["draws"]![0]!["bound"] = 1;
        AssertMismatch();

        void AssertMismatch() => Assert.Equal("slot-prismfall-proof-mismatch",
            Assert.Single(OceanOdysseySpinEvidence.InspectNative(summary, JsonSerializer.SerializeToElement(data))).Code);
    }

    [Fact]
    public void APreparedSpinIsBoundToTheAccountRequestRulesAndStake()
    {
        var round = Prepare();
        var spin = round.Prismfall!;
        foreach (var changed in new[]
        {
            round with { AccountId = "other-player" },
            round with { Request = round.Request with { OperationId = "other-spin-operation" } },
            round with { Prismfall = spin with { RulesSha256 = "old-rules" } },
            round with { Prismfall = spin with { Draws = [.. spin.Draws, new(2, 1)] } },
            round with { WagerCents = 0 },
            round with { PayoutCents = round.PayoutCents + 1 }
        })
            Assert.Throws<GameWalletUnavailableException>(() => PrismfallRoundPolicy.Validate(changed));
    }

    [Fact]
    public void VersionlessRequestDigestsKeepTheHistoricalWireFormat()
    {
        var request = new OceanOdysseyRoundRequest("pre-migration-spin", 10, false);
        Assert.Equal("""{"operationId":"pre-migration-spin","wagerPoints":10,"useFreeSpin":false,"useSpecialBoost":false}""",
            JsonSerializer.Serialize(request, Json));
    }

    private static OceanOdysseyPreparedRound Prepare() => PrismfallRoundPolicy.Prepare(Player,
        new("prismfall-audit-operation", 100, false, EngineVersion: PrismfallEngine.EngineVersion),
        new ClassicSlotRoundState(0, 0, null, 3, 65, 5, new Dictionary<string, long>(), new Dictionary<string, long>()),
        DateTime.UtcNow, null, new FirstDraw());

    private static OceanOdysseyRoundResult Settle(OceanOdysseyPreparedRound round)
    {
        var id = round.Prismfall!.SpinId.ToString("N");
        var wagered = 50_000 - round.WagerCents;
        var receipt = new GameWalletSettlementReceipt(GameWalletSettlementIdentity.CreateId(OceanOdysseyEngine.GameId, Player, id),
            $"{id}-wager", round.PayoutCents > 0 ? $"{id}-payout" : null, 50_000, wagered, wagered + round.PayoutCents,
            DateTimeOffset.UtcNow, false, false, LegacyFreeGamesRemaining: 0);
        return new(OceanOdysseyRoundStateReply.From(round.After, balanceCents: receipt.BalanceAfterCents), receipt)
            { Round = round, ChargedWagerCents = round.WagerCents };
    }

    private sealed class FirstDraw : IGameRandomSource
    {
        public int Next(int maximumExclusive) => 0;
    }
}
