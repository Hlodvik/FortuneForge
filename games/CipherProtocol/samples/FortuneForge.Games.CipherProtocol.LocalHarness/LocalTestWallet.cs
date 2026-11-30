using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.Server;

namespace FortuneForge.Games.CipherProtocol.LocalHarness;

/// <summary>Test funds only, implementing the same reserve/complete journal protocol as the platform wallet.</summary>
public sealed class LocalTestWallet(long initialBalanceCents = 100_000, IReadOnlySet<string>? additionalTestAccounts = null) : IGameWalletClient, IGameWalletAccountReader
{
    public const string AccountId = "cipher-protocol-local-test";
    private readonly object gate = new();
    private readonly Dictionary<(string Account, string Operation, GameWalletSettlementPhase Phase),
        (string Digest, GameWalletSettlementRequest Request, GameWalletSettlementReceipt Receipt)> receipts = [];
    private readonly List<(string AccountId, long AmountCents)> entries = [];
    public IReadOnlyList<(string AccountId, long AmountCents)> JournalEntries { get { lock (gate) return entries.ToArray(); } }

    public Task<GameWalletAccountState> GetStateAsync(string accountId, CancellationToken token)
    {
        ValidateAccount(accountId);
        token.ThrowIfCancellationRequested();
        lock (gate) return Task.FromResult(new GameWalletAccountState(0, Balance(accountId), "Local test funds"));
    }

    public Task<GameWalletSettlementReceipt> SettleAsync(string accountId, GameWalletSettlementRequest request, CancellationToken token)
    {
        ValidateAccount(accountId);
        token.ThrowIfCancellationRequested();
        if (request.WagerCents < 0 || request.PayoutCents < 0 || request.SpendLegacyFreeGame ||
            request.ExpectedLegacyFreeGamesRemaining is not null ||
            request.Phase == GameWalletSettlementPhase.Reserve && (request.PayoutCents != 0 || request.ReservationSha256 is not null) ||
            request.Phase == GameWalletSettlementPhase.CompleteReservation && (request.WagerCents != 0 || request.ReservationSha256 is null) ||
            request.Phase == GameWalletSettlementPhase.Direct)
            throw new ArgumentException("This isolated wallet accepts the production reserve/complete protocol only.");
        lock (gate)
        {
            var key = (accountId, request.OperationId, request.Phase);
            var digest = CipherProtocolPaidContract.Hash(request);
            if (receipts.TryGetValue(key, out var existing))
            {
                if (digest != existing.Digest) throw new GameWalletConflictException();
                return Task.FromResult(existing.Receipt with { WasAlreadySettled = true });
            }
            if (request.Phase == GameWalletSettlementPhase.CompleteReservation &&
                (!receipts.TryGetValue((accountId, request.OperationId, GameWalletSettlementPhase.Reserve), out var hold) ||
                 hold.Receipt.InsufficientFunds || hold.Request.OutcomeSha256 != request.ReservationSha256))
                throw new GameWalletConflictException();
            var before = Balance(accountId);
            var declined = before < GameWalletBalanceRequirement.RequiredCents(request.WagerCents, request.MinimumBalanceBeforeCents);
            var afterWager = declined ? before : checked(before - request.WagerCents);
            var after = declined ? before : checked(afterWager + request.PayoutCents);
            var id = request.Phase == GameWalletSettlementPhase.CompleteReservation
                ? GameWalletSettlementIdentity.CreateCompletionId(CipherProtocolPaidContract.GameId, accountId, request.OperationId)
                : GameWalletSettlementIdentity.CreateId(CipherProtocolPaidContract.GameId, accountId, request.OperationId);
            var receipt = new GameWalletSettlementReceipt(id,
                !declined && request.WagerCents > 0 ? id + "-wager" : null,
                !declined && request.PayoutCents > 0 ? id + "-payout" : null,
                before, afterWager, after, DateTimeOffset.UtcNow, false, declined, LegacyFreeGamesRemaining: 0);
            if (!GameWalletReceiptVerifier.MatchesSettlement(receipt, CipherProtocolPaidContract.GameId, accountId, request))
                throw new GameWalletUnavailableException();
            if (!declined)
            {
                if (request.WagerCents > 0) entries.Add((accountId, -request.WagerCents));
                if (request.PayoutCents > 0) entries.Add((accountId, request.PayoutCents));
            }
            receipts[key] = (digest, request, receipt);
            return Task.FromResult(receipt);
        }
    }

    private long Balance(string account) => checked(initialBalanceCents +
        (GameWalletJournal.Aggregate(entries).FirstOrDefault(entry => entry.AccountId == account)?.NetCents ?? 0));
    private void ValidateAccount(string account)
    {
        if (account != AccountId && !(account.StartsWith("cipher-protocol-test-", StringComparison.Ordinal) &&
            additionalTestAccounts?.Contains(account) == true))
            throw new UnauthorizedAccessException("This wallet only contains isolated local test accounts.");
    }
}
