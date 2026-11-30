using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.Abstractions.Auditing;
using System.Text.Json.Serialization;

namespace FortuneForge.Games.CipherProtocol.Server;

public sealed record CipherProtocolAccountData(CipherProtocolState State, string? PendingOperationId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] long? LastWagerCents = null)
{
    public static CipherProtocolAccountData Initial { get; } = new(CipherProtocolState.Initial, null);
}

public sealed record CipherProtocolOperation(string AccountId, CipherProtocolSpinRequest Request,
    string RequestSha256, Guid SpinId, DateTimeOffset PreparedAtUtc, CipherProtocolState Before,
    long DebitCents, string AdmissionSha256, string Status,
    GameWalletSettlementReceipt? Reservation = null, CipherProtocolSpinOutcome? Outcome = null,
    string? OutcomeSha256 = null, CipherProtocolSpinResponse? Result = null,
    GameRequestObservation? Observation = null)
{
    public CipherProtocolPendingOperation Pending => new(Request.OperationId, Request.WagerCents, Status);
}

public sealed record CipherProtocolStoreView(CipherProtocolAccountData Account,
    CipherProtocolOperation? Operation, CipherProtocolOperation? Pending);
public sealed record CipherProtocolStoreMutation<T>(T Value,
    CipherProtocolAccountData? Account = null, CipherProtocolOperation? Operation = null);

/// <summary>Server-owned wager selection and one-time recovery from the paid operation journal.</summary>
public static class CipherProtocolWagerHistory
{
    public const long DefaultWagerCents = 500;
    public static long SelectedWager(CipherProtocolStoreView view) =>
        view.Account.State.Bonus?.WagerCents ?? view.Pending?.Request.WagerCents ??
        (IsAllowed(view.Account.LastWagerCents) ? view.Account.LastWagerCents!.Value : DefaultWagerCents);

    public static bool NeedsRecovery(CipherProtocolAccountData account) =>
        !IsAllowed(account.LastWagerCents) && account.State.Version > 0 &&
        account.State.Bonus is null && account.PendingOperationId is null;

    public static long? RecoverLastWager(string accountId, CipherProtocolAccountData account,
        IEnumerable<CipherProtocolOperation> operations) => operations
        .Where(operation => IsSettledForAccount(operation, accountId, account.State.Version))
        .OrderByDescending(operation => operation.Result!.State.Version)
        .ThenByDescending(operation => operation.PreparedAtUtc)
        .Select(operation => (long?)operation.Request.WagerCents).FirstOrDefault();

    private static bool IsAllowed(long? wager) => wager is { } amount && CipherProtocolDefinition.WagersCents.Contains(amount);

    private static bool IsSettledForAccount(CipherProtocolOperation operation, string accountId, int version)
    {
        if (operation.AccountId != accountId || operation.Status != "settled" || operation.Request is not { } request ||
            !Guid.TryParseExact(request.OperationId, "N", out var operationId) || operationId == Guid.Empty ||
            !IsAllowed(request.WagerCents) || operation.RequestSha256 != CipherProtocolPaidContract.Hash(request) ||
            operation.Outcome is not { } outcome || operation.Result is not { } result ||
            operation.Before is not { } before || before.Version is < 0 or int.MaxValue ||
            outcome.State is not { } state || result.State is null || result.Outcome is null || result.Wallet is null ||
            outcome.GameId != CipherProtocolPaidContract.GameId || outcome.SpinId != operation.SpinId ||
            outcome.WagerCents != request.WagerCents || !CipherProtocolDefinition.IsSupportedMathModel(outcome.MathModelId) ||
            outcome.MathModelId != before.MathModelId || state.MathModelId != outcome.MathModelId ||
            state.Version != before.Version + 1 || state.Version > version || outcome.WinCents < 0 ||
            operation.OutcomeSha256 != CipherProtocolPaidContract.Hash(outcome) || result.OperationId != request.OperationId ||
            result.GameId != CipherProtocolPaidContract.GameId || result.MathModelId != outcome.MathModelId ||
            CipherProtocolPaidContract.Hash(result.Outcome) != operation.OutcomeSha256 ||
            CipherProtocolPaidContract.Hash(result.State) != CipherProtocolPaidContract.Hash(outcome.State)) return false;
        var completion = new GameWalletSettlementRequest(request.OperationId, operation.OutcomeSha256, 0,
            outcome.WinCents, Phase: GameWalletSettlementPhase.CompleteReservation, ReservationSha256: operation.AdmissionSha256);
        return GameWalletReceiptVerifier.MatchesSettlement(result.Wallet, CipherProtocolPaidContract.GameId, accountId, completion) &&
            !result.Wallet.InsufficientFunds;
    }
}

/// <summary>Executes one serializable account-and-operation update. Never invoke wallet I/O in the callback.</summary>
public interface ICipherProtocolRoundStore
{
    Task<T> ExecuteAsync<T>(string accountId, string? operationId,
        Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update,
        CancellationToken cancellationToken);
}
