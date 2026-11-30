using System.Text.Json;
using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.Abstractions.Wallet;
using Google.Cloud.Firestore;

namespace FortuneForge.Games.CipherProtocol.Server;

/// <summary>Package-owned journal and progression over the platform's existing Firestore infrastructure.</summary>
public sealed class FirestoreCipherProtocolRoundStore(FirestoreDb database) : ICipherProtocolRoundStore
{
    public const string AccountsCollection = "cipherProtocolAccountsV1";
    public const string OperationsCollection = "cipherProtocolOperationsV1";

    public Task<T> ExecuteAsync<T>(string accountId, string? operationId,
        Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update, CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(accountId);
        return database.RunTransactionAsync(async tx =>
        {
            var accountRef = database.Collection(AccountsCollection).Document(Key(accountId));
            var accountDocument = await tx.GetSnapshotAsync(accountRef, cancellationToken);
            var account = accountDocument.Exists
                ? Read<CipherProtocolAccountData>(accountDocument, accountId)
                : CipherProtocolAccountData.Initial;
            CipherProtocolOperation? operation = null;
            CipherProtocolOperation? pending = null;
            if (operationId is not null)
            {
                var doc = await tx.GetSnapshotAsync(Operation(accountId, operationId), cancellationToken);
                if (doc.Exists) operation = ReadOperation(doc, accountId, operationId);
            }
            if (account.PendingOperationId is { } pendingId)
            {
                if (pendingId == operationId) pending = operation;
                else
                {
                    var doc = await tx.GetSnapshotAsync(Operation(accountId, pendingId), cancellationToken);
                    if (doc.Exists) pending = ReadOperation(doc, accountId, pendingId);
                }
                if (pending is null || pending.Status is "settled" or "declined") throw new GameWalletUnavailableException();
            }
            var recoveredWager = false;
            if (CipherProtocolWagerHistory.NeedsRecovery(account))
            {
                // Legacy envelopes keep their original JSON. Recover once using the existing
                // accountId single-field index; no history documents or settlement hashes change.
                var history = await tx.GetSnapshotAsync(database.Collection(OperationsCollection)
                    .WhereEqualTo("accountId", accountId), cancellationToken);
                var wager = CipherProtocolWagerHistory.RecoverLastWager(accountId, account,
                    history.Documents.Select(document => ReadOperation(document, accountId)));
                if (wager is not null) { account = account with { LastWagerCents = wager }; recoveredWager = true; }
            }
            var mutation = update(new(account, operation, pending));
            if (mutation.Operation is { } saved)
            {
                if (operationId is null || saved.AccountId != accountId || saved.Request.OperationId != operationId)
                    throw new InvalidOperationException("Operation persistence must retain its account and request identity.");
                var reference = Operation(accountId, operationId);
                tx.Set(reference, Write(accountId, saved));
                if (saved.Status == "settled" && operation?.Status != "settled")
                {
                    var report = CipherProtocolAnalytics.Capture(saved, reference.Id);
                    if (mutation.Account is not { PendingOperationId: null } progressed || saved.Result is not { } result ||
                        CipherProtocolPaidContract.Hash(progressed.State) != CipherProtocolPaidContract.Hash(result.State))
                        throw new GameWalletUnavailableException();
                    tx.Create(database.Collection(GameAnalyticsOutbox.CollectionName).Document(report.Outbox.Id), report.Outbox.Fields);
                    tx.Set(database.Collection("catalogPlayerActivity").Document(report.ParticipationOwnerKey)
                        .Collection("games").Document(report.ParticipationGameId), report.ParticipationFields, SetOptions.MergeAll);
                }
            }
            if ((mutation.Account ?? (recoveredWager ? account : null)) is { } next) tx.Set(accountRef, Write(accountId, next));
            return mutation.Value;
        }, cancellationToken: cancellationToken);
    }

    private DocumentReference Operation(string account, string operation) =>
        database.Collection(OperationsCollection).Document(Key(account + "\n" + operation));
    private static string Key(string value) => CipherProtocolPaidContract.HashText(CipherProtocolPaidContract.GameId + "\n" + value);
    private static Dictionary<string, object> Write<T>(string account, T value)
    {
        var json = JsonSerializer.Serialize(value, CipherProtocolPaidContract.Json);
        return new() { ["accountId"] = account, ["gameId"] = CipherProtocolPaidContract.GameId,
            ["json"] = json, ["sha256"] = CipherProtocolPaidContract.HashText(json) };
    }
    private static T Read<T>(DocumentSnapshot doc, string account)
    {
        if (doc.GetValue<string>("accountId") != account || doc.GetValue<string>("gameId") != CipherProtocolPaidContract.GameId)
            throw new GameWalletUnavailableException();
        var json = doc.GetValue<string>("json");
        if (doc.GetValue<string>("sha256") != CipherProtocolPaidContract.HashText(json)) throw new GameWalletUnavailableException();
        return JsonSerializer.Deserialize<T>(json, CipherProtocolPaidContract.Json) ?? throw new GameWalletUnavailableException();
    }
    private static CipherProtocolOperation ReadOperation(DocumentSnapshot doc, string account, string? operation = null)
    {
        var saved = Read<CipherProtocolOperation>(doc, account);
        if (saved.AccountId != account || saved.Request is null ||
            operation is not null && saved.Request.OperationId != operation ||
            doc.Id != Key(account + "\n" + saved.Request.OperationId) ||
            saved.RequestSha256 != CipherProtocolPaidContract.Hash(saved.Request)) throw new GameWalletUnavailableException();
        return saved;
    }
}
