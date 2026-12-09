using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.Abstractions.Auditing;
using Microsoft.Extensions.Options;

namespace FortuneForge.Games.CipherProtocol.Server;

/// <summary>Admission, durable recovery, and settlement for the authoritative production engine.</summary>
public sealed class CipherProtocolRoundService(ICipherProtocolRoundStore store, CipherProtocolEngine engine,
    IGameWalletClient wallet, IGameWalletAccountReader accounts, IOptions<CipherProtocolPaidOptions> options,
    TimeProvider clock)
{
    public async Task<CipherProtocolStateResponse> ReadStateAsync(string accountId, CancellationToken token)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(accountId);
        var view = await store.ExecuteAsync(accountId, null, value => new CipherProtocolStoreMutation<CipherProtocolStoreView>(value), token);
        ValidatePersistedState(view.Account.State);
        if (view.Pending is { } pending) ValidatePersistedState(pending.Before);
        var balance = await accounts.GetStateAsync(accountId, token);
        return new(CipherProtocolPaidContract.GameId, view.Account.State.MathModelId,
            options.Value.AllowNewPaidRounds || view.Account.State.Bonus is not null || view.Pending is not null,
            CipherProtocolPaidContract.AllowedWagersCents,
            CipherProtocolWagerHistory.SelectedWager(view),
            balance.SlotsCreditsBalanceCents ?? throw new GameWalletUnavailableException(),
            view.Account.State, view.Pending?.Pending);
    }

    public async Task<CipherProtocolSpinResponse> SpinAsync(string accountId, CipherProtocolSpinRequest request,
        CancellationToken token)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(accountId);
        CipherProtocolPaidContract.Validate(request);
        var observation = GameSecurityContext.Current;
        if (observation is not null && (observation.UserId != accountId || observation.GameId != CipherProtocolPaidContract.GameId))
            throw new CipherProtocolRequestException("account_changed", "The authenticated request observation belongs to a different account or game.", 409);
        var saved = await store.ExecuteAsync(accountId, request.OperationId, view =>
            new CipherProtocolStoreMutation<CipherProtocolOperation?>(CheckRequest(view.Operation, request)), token);
        if (saved is null)
        {
            // Admission checks and the wallet's atomic reserve both precede any random draw.
            var balance = await accounts.GetStateAsync(accountId, token);
            saved = await store.ExecuteAsync<CipherProtocolOperation?>(accountId, request.OperationId, view =>
            {
                if (CheckRequest(view.Operation, request) is { } existing) return new(existing);
                if (view.Pending is { } pending)
                    throw new CipherProtocolRequestException("round_pending", "Recover the original spin before starting another.", 409, pending.Pending);
                var before = view.Account.State;
                ValidatePersistedState(before);
                if (before.Bonus is { } bonus && request.WagerCents != bonus.WagerCents)
                    throw new CipherProtocolRequestException("bonus_wager_locked", "Complete this bonus at its original wager.", 409);
                if (before.Bonus is null && !options.Value.AllowNewPaidRounds)
                    throw new CipherProtocolRequestException("paid_rounds_disabled", "New paid rounds are disabled pending math verification.", 503);
                var debit = before.Bonus is null ? request.WagerCents : 0;
                if (balance.SlotsCreditsBalanceCents is not { } credits) throw new GameWalletUnavailableException();
                if (credits < debit) throw InsufficientFunds();
                // Only a newly admitted cash round adopts current math. Existing operations and
                // active bonuses retain the version already committed to their saved Before state.
                if (before.Bonus is null && before.MathModelId != CipherProtocolDefinition.MathModelId)
                {
                    before = before with { MathModelId = CipherProtocolDefinition.MathModelId };
                    ValidatePersistedState(before);
                }
                var spinId = Guid.NewGuid();
                var preparedAt = clock.GetUtcNow();
                var admission = CipherProtocolPaidContract.Hash(new
                    { accountId, request, spinId, preparedAt, before, debit, observation, gameId = CipherProtocolPaidContract.GameId });
                var operation = new CipherProtocolOperation(accountId, request, CipherProtocolPaidContract.Hash(request),
                    spinId, preparedAt, before, debit, admission, "prepared", Observation: observation);
                return new CipherProtocolStoreMutation<CipherProtocolOperation?>(operation,
                    view.Account with { State = before, PendingOperationId = request.OperationId }, operation);
            }, token) ?? throw new GameWalletUnavailableException();
        }
        if (saved.Result is { } replay) return replay;
        if (saved.Status == "declined") throw InsufficientFunds();
        ValidatePersistedState(saved.Before);
        if (saved.Outcome is { } prepared)
        {
            ValidateOutcome(saved, prepared);
            if (saved.OutcomeSha256 != CipherProtocolPaidContract.Hash(prepared)) throw new GameWalletUnavailableException();
        }

        if (saved.Reservation is null)
        {
            var reserveRequest = ReservationRequest(saved);
            var receipt = await SettleAsync(accountId, reserveRequest, token);
            var normalized = receipt with { WasAlreadySettled = false };
            saved = await store.ExecuteAsync<CipherProtocolOperation>(accountId, request.OperationId, view =>
            {
                if (CheckRequest(view.Operation, request) is { Status: "settled" or "declined" } finished) return new(finished);
                var current = RequirePending(view, request);
                if (current.Reservation is not null) return new(current);
                var next = current with { Reservation = normalized, Status = receipt.InsufficientFunds ? "declined" : "reserved" };
                return new(next, receipt.InsufficientFunds ? view.Account with { PendingOperationId = null } : null, next);
            }, token);
            if (saved.Status == "declined") throw InsufficientFunds();
            if (saved.Result is { } concurrentlyCompleted) return concurrentlyCompleted;
        }

        saved = await store.ExecuteAsync<CipherProtocolOperation>(accountId, request.OperationId, view =>
        {
            if (CheckRequest(view.Operation, request) is { Result: not null } final) return new(final);
            var current = RequirePending(view, request);
            if (current.Outcome is not null) return new(current);
            if (current.Reservation is null || current.Reservation.InsufficientFunds) throw new GameWalletUnavailableException();
            var outcome = engine.Spin(current.Request.WagerCents, current.Before, current.SpinId);
            ValidateOutcome(current, outcome);
            var next = current with { Outcome = outcome, OutcomeSha256 = CipherProtocolPaidContract.Hash(outcome), Status = "outcome_prepared" };
            return new(next, Operation: next);
        }, token);
        if (saved.Result is { } completedReplay) return completedReplay;

        var completion = new GameWalletSettlementRequest(saved.Request.OperationId,
            saved.OutcomeSha256 ?? throw new GameWalletUnavailableException(), 0,
            saved.Outcome?.WinCents ?? throw new GameWalletUnavailableException(),
            Phase: GameWalletSettlementPhase.CompleteReservation, ReservationSha256: saved.AdmissionSha256);
        var settled = await SettleAsync(accountId, completion, token);
        return await store.ExecuteAsync<CipherProtocolSpinResponse>(accountId, request.OperationId, view =>
        {
            if (CheckRequest(view.Operation, request)?.Result is { } existing) return new(existing);
            var current = RequirePending(view, request);
            if (current.Outcome is not { } outcome || current.OutcomeSha256 != completion.OutcomeSha256 ||
                current.OutcomeSha256 != CipherProtocolPaidContract.Hash(outcome)) throw new GameWalletUnavailableException();
            var result = new CipherProtocolSpinResponse(request.OperationId, CipherProtocolPaidContract.GameId,
                outcome.MathModelId, settled.BalanceAfterCents, outcome, outcome.State,
                settled with { WasAlreadySettled = false });
            var next = current with { Status = "settled", Result = result };
            return new(result, new(outcome.State, null, outcome.WagerCents), next);
        }, token);
    }

    private async Task<GameWalletSettlementReceipt> SettleAsync(string account, GameWalletSettlementRequest request, CancellationToken token)
    {
        GameWalletSettlementReceipt receipt;
        try { receipt = await wallet.SettleAsync(account, request, token); }
        catch (GameWalletConflictException error) { throw new GameWalletUnavailableException(error); }
        if (!GameWalletReceiptVerifier.MatchesSettlement(receipt, CipherProtocolPaidContract.GameId, account, request) ||
            receipt.InsufficientLegacyFreeGames || receipt.LegacyFreeGamesCountMismatch ||
            request.Phase == GameWalletSettlementPhase.CompleteReservation && receipt.InsufficientFunds)
            throw new GameWalletUnavailableException();
        return receipt;
    }

    private static GameWalletSettlementRequest ReservationRequest(CipherProtocolOperation operation) =>
        new(operation.Request.OperationId, operation.AdmissionSha256, operation.DebitCents, 0,
            Phase: GameWalletSettlementPhase.Reserve);

    private static CipherProtocolOperation? CheckRequest(CipherProtocolOperation? operation, CipherProtocolSpinRequest request)
    {
        if (operation is not null && (operation.Request != request || operation.RequestSha256 != CipherProtocolPaidContract.Hash(request)))
            throw new CipherProtocolRequestException("operation_conflict", "This operation ID belongs to different spin options.", 409);
        return operation;
    }

    private static CipherProtocolOperation RequirePending(CipherProtocolStoreView view, CipherProtocolSpinRequest request)
    {
        var operation = CheckRequest(view.Operation, request) ?? throw new GameWalletUnavailableException();
        if (view.Account.PendingOperationId != request.OperationId || view.Pending?.SpinId != operation.SpinId ||
            CipherProtocolPaidContract.Hash(view.Account.State) != CipherProtocolPaidContract.Hash(operation.Before))
            throw new GameWalletUnavailableException();
        return operation;
    }

    private static void ValidateOutcome(CipherProtocolOperation operation, CipherProtocolSpinOutcome outcome)
    {
        if (outcome.SpinId != operation.SpinId || outcome.GameId != CipherProtocolPaidContract.GameId ||
            outcome.MathModelId != operation.Before.MathModelId || outcome.WagerCents != operation.Request.WagerCents ||
            outcome.IsBonusSpin != (operation.Before.Bonus is not null) || outcome.WinCents < 0 ||
            outcome.State.Version != checked(operation.Before.Version + 1) || outcome.State.MathModelId != outcome.MathModelId ||
            !CipherProtocolEngine.VerifyReplay(operation.Before, outcome))
            throw new GameWalletUnavailableException();
    }

    private static void ValidatePersistedState(CipherProtocolState state)
    {
        try { CipherProtocolEngine.ValidateState(state); }
        catch (ArgumentException error) { throw new GameWalletUnavailableException(error); }
    }

    private static CipherProtocolRequestException InsufficientFunds() =>
        new("insufficient_funds", "The wallet has insufficient funds for this wager.", 409);
}
