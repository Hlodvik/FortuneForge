using System.Collections.Frozen;
using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.Abstractions.Wallet;

namespace FortuneForge.Games.CipherProtocol.Server;

/// <summary>Package-owned canonical reporting of validated, settled operations.</summary>
public static class CipherProtocolAnalytics
{
    public const string CanonicalGameId = "cipher-protocol";
    private static readonly IReadOnlySet<string> RegisteredGameIds = new[] { CanonicalGameId }.ToFrozenSet(StringComparer.Ordinal);

    internal static CipherProtocolSettlementReport Capture(CipherProtocolOperation operation, string sourceDocumentId)
    {
        if (operation.Status != "settled" || operation.Result is not { } result || operation.Outcome is not { } outcome ||
            operation.Reservation is not { } reservation || result.Wallet is not { } receipt ||
            operation.RequestSha256 != CipherProtocolPaidContract.Hash(operation.Request) ||
            operation.OutcomeSha256 != CipherProtocolPaidContract.Hash(outcome) ||
            result.OperationId != operation.Request.OperationId || result.GameId != CipherProtocolPaidContract.GameId ||
            outcome.GameId != result.GameId || outcome.SpinId != operation.SpinId ||
            outcome.WagerCents != operation.Request.WagerCents || result.MathModelId != outcome.MathModelId ||
            CipherProtocolPaidContract.Hash(result.Outcome) != operation.OutcomeSha256 ||
            CipherProtocolPaidContract.Hash(result.State) != CipherProtocolPaidContract.Hash(outcome.State) ||
            result.BalanceCents != receipt.BalanceAfterCents ||
            operation.DebitCents != (outcome.IsBonusSpin ? 0 : outcome.WagerCents)) throw new GameWalletUnavailableException();

        var reserve = new GameWalletSettlementRequest(operation.Request.OperationId, operation.AdmissionSha256,
            operation.DebitCents, 0, Phase: GameWalletSettlementPhase.Reserve);
        var completion = new GameWalletSettlementRequest(operation.Request.OperationId, operation.OutcomeSha256, 0,
            outcome.WinCents, Phase: GameWalletSettlementPhase.CompleteReservation, ReservationSha256: operation.AdmissionSha256);
        if (!GameWalletReceiptVerifier.MatchesSettlement(reservation, result.GameId, operation.AccountId, reserve) ||
            !GameWalletReceiptVerifier.MatchesSettlement(receipt, result.GameId, operation.AccountId, completion) ||
            reservation.InsufficientFunds || receipt.InsufficientFunds || receipt.InsufficientLegacyFreeGames ||
            receipt.LegacyFreeGamesCountMismatch) throw new GameWalletUnavailableException();

        var completed = receipt.SettledAtUtc.UtcDateTime;
        DateTime? started = operation.PreparedAtUtc.UtcDateTime;
        if (started > completed) started = null; // Wallet clock skew cannot invent an elapsed duration.
        var outbox = GameAnalyticsOutbox.Create(new(CanonicalGameId, operation.SpinId.ToString("N"), operation.AccountId,
            "paid", true, completed, started, operation.DebitCents, outcome.WinCents,
            FirestoreCipherProtocolRoundStore.OperationsCollection, sourceDocumentId), RegisteredGameIds)!;
        var participation = AcceptedGameParticipationDocuments.Create(operation.AccountId, CanonicalGameId, completed, RegisteredGameIds);
        return new(outbox, participation.DocOwnerKey, participation.GameId, participation.Fields);
    }
}

internal sealed record CipherProtocolSettlementReport(GameAnalyticsOutboxDocument Outbox, string ParticipationOwnerKey,
    string ParticipationGameId, Dictionary<string, object> ParticipationFields);
