using System.Text.Json;
using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Persistence;
using Google.Cloud.Firestore;

namespace FortuneForge.Games.OceanOdyssey.Server;

/// <summary>Projects the whole spin chain to one platform result, one audit and one settlement.</summary>
internal static class PrismfallReport
{
    private const string AuditId = OceanOdysseyPaidRouteContract.AuditGameId;
    private const long SchemaVersion = 8;
    private sealed record EngineAudit(string EngineVersion, DateTime GeneratedAtUtc, string RulesSha256);
    private sealed record Evidence(PrismfallSpinResponse Result, EngineAudit EngineAudit,
        OceanOdysseyPreparedRound Prismfall, GameWalletSettlementReceipt Wallet, string EngineOutcomeSha256,
        string WalletSettlementId, long OutcomeSchemaVersion);

    internal static ClassicSlotPaidReport Capture(OceanOdysseyPreparedRound round, OceanOdysseyRoundResult settled,
        DateTime completedAtUtc)
    {
        var spin = round.Prismfall ?? throw new GameWalletUnavailableException();
        var result = PrismfallSpinResponse.From(settled);
        var spinId = spin.SpinId.ToString("N");
        var wallet = settled.Wallet;
        var audit = new EngineAudit(result.EngineVersion, spin.GeneratedAtUtc, spin.RulesSha256);
        var proof = new Evidence(result, audit, round with { Observation = null }, wallet, round.OutcomeSha256,
            wallet.SettlementId, SchemaVersion);
        Validate(proof, completedAtUtc);
        using var observation = round.Observation is { } observed ? GameSecurityContext.Push(observed) : null;
        var summary = SinglePlayerRoundRecord.Create(AuditId, spinId, round.AccountId,
            round.WagerCents, round.PayoutCents, round.StartedAtUtc, completedAtUtc,
            ClassicSlotReportWriter.ResultCollection, spinId, proof, "slot-reels-paylines-and-features-v1",
            settlementVerified: true, outcomeAuditorVersion: "slot-outcome-auditor-v1");
        var journal = GameSecurityEventDocuments.Capture(AuditId, spinId, 1, completedAtUtc,
            proof, [round.AccountId], "round-settled");
        var fields = new Dictionary<string, object>
        {
            ["spinId"] = spinId, ["admissionId"] = round.AdmissionId.ToString("N"),
            ["requestId"] = round.Observation?.RequestId ?? string.Empty,
            ["userId"] = round.AccountId, ["gameId"] = result.GameId,
            ["engineVersion"] = audit.EngineVersion, ["rulesSha256"] = audit.RulesSha256,
            ["outcomeSchemaVersion"] = SchemaVersion, ["engineOutcomeSha256"] = round.OutcomeSha256,
            ["walletRoundSettlementId"] = wallet.SettlementId,
            ["wageredSlotsCredits"] = round.WagerCents / 100d, ["payoutWagerPoints"] = result.WagerPoints,
            ["wonSlotsCredits"] = round.PayoutCents / 100d, ["isFreeSpin"] = false,
            ["netSlotsCredits"] = (round.PayoutCents - round.WagerCents) / 100d,
            ["result"] = round.PayoutCents > 0 ? "win" : "loss",
            ["admittedAtUtc"] = Timestamp.FromDateTime(round.StartedAtUtc),
            ["engineGeneratedAtUtc"] = Timestamp.FromDateTime(spin.GeneratedAtUtc),
            ["createdAt"] = Timestamp.FromDateTime(completedAtUtc),
            ["visibleSymbolWindow"] = SlotSpinResultFields.VisibleSymbolWindow(result.Steps[^1].Grid),
            ["payoutBreakdown"] = new Dictionary<string, object>
            {
                ["totalPoints"] = result.AwardPoints,
                ["paylines"] = result.Steps.SelectMany((step, index) => step.Wins.Select(win =>
                    new Dictionary<string, object>
                    {
                        ["step"] = index, ["paylineId"] = win.Line, ["amountPoints"] = win.AwardPoints,
                        ["symbolId"] = win.Symbol, ["direction"] = win.Direction, ["length"] = win.Count
                    })).ToArray()
            },
            ["slotSettlementJson"] = JsonSerializer.Serialize(result, RoundAuditCapture.Json)
        };
        return ClassicSlotReportWriter.Prepare(fields, summary, journal,
            new Dictionary<string, Dictionary<string, object>>());
    }

    internal static IReadOnlyList<RoundAuditFinding> Inspect(RoundAuditSummary summary, JsonElement data)
    {
        try
        {
            var proof = data.Deserialize<Evidence>(RoundAuditCapture.Json) ?? throw Invalid();
            var round = proof.Prismfall;
            Validate(proof, summary.CompletedAtUtc);
            if (summary.GameId != AuditId || summary.RoundId != proof.Result.SpinId.ToString("N") ||
                summary.Participants is not [{ IsAccountBacked: true } player] || player.ActorId != round.AccountId ||
                player.WagerCents != round.WagerCents || player.PayoutCents != round.PayoutCents ||
                player.NetCents != round.PayoutCents - round.WagerCents ||
                Microseconds(summary.StartedAtUtc) != Microseconds(round.StartedAtUtc))
                throw Invalid();
            return [];
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException or ArgumentException or
            OverflowException or NullReferenceException or GameWalletUnavailableException)
        {
            return [new("slot-prismfall-proof-mismatch", "error",
                "Prismfall's recorded draws, respins and wallet settlement could not be reproduced.")];
        }
    }

    private static void Validate(Evidence proof, DateTime completed)
    {
        var round = proof.Prismfall;
        PrismfallRoundPolicy.Validate(round);
        var spin = round.Prismfall!;
        var spinId = spin.SpinId.ToString("N");
        var wallet = proof.Wallet;
        var ids = GameWalletTransactionIds.Create(spinId, wallet.SettlementId, GameWalletTransactionIdLayout.LegacyOperation);
        if (proof.OutcomeSchemaVersion != SchemaVersion || proof.EngineOutcomeSha256 != round.OutcomeSha256 ||
            proof.EngineAudit != new EngineAudit(round.Request.EngineVersion!, spin.GeneratedAtUtc, spin.RulesSha256) ||
            Microseconds(completed) != Math.Max(Microseconds(wallet.SettledAtUtc.UtcDateTime), Microseconds(spin.GeneratedAtUtc)) ||
            proof.WalletSettlementId != wallet.SettlementId ||
            wallet.SettlementId != GameWalletSettlementIdentity.CreateId(OceanOdysseyEngine.GameId, round.AccountId, spinId) ||
            wallet.InsufficientFunds || wallet.InsufficientLegacyFreeGames || wallet.LegacyFreeGamesCountMismatch ||
            wallet.LegacyFreeGamesRemaining != 0 || wallet.LegacyFreeGameTransactionId is not null ||
            wallet.WagerTransactionId != ids.WagerId ||
            wallet.PayoutTransactionId != (round.PayoutCents > 0 ? ids.PayoutId : null) ||
            wallet.BalanceAfterWagerCents < 0 || checked(wallet.BalanceBeforeCents - wallet.BalanceAfterWagerCents) != round.WagerCents ||
            checked(wallet.BalanceAfterCents - wallet.BalanceAfterWagerCents) != round.PayoutCents)
            throw Invalid();
        var expected = PrismfallSpinResponse.Capture(round, wallet.BalanceAfterCents);
        if (JsonSerializer.Serialize(expected, RoundAuditCapture.Json) != JsonSerializer.Serialize(proof.Result, RoundAuditCapture.Json))
            throw Invalid();
    }

    private static long Microseconds(DateTime date) => date.Ticks / TimeSpan.TicksPerMicrosecond;
    private static InvalidOperationException Invalid() => new("Prismfall settlement evidence does not match the recorded spin.");
}
