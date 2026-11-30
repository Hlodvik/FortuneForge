using System.Text.Json;
using FortuneForge.Games.CipherProtocol.Server;

namespace FortuneForge.Games.CipherProtocol.LocalHarness;

/// <summary>Isolated test storage adapter. It contains no outcome generation or game progression rules.</summary>
public sealed class InMemoryCipherProtocolRoundStore : ICipherProtocolRoundStore
{
    private readonly object gate = new();
    private readonly Dictionary<string, CipherProtocolAccountData> accounts = new(StringComparer.Ordinal);
    private readonly Dictionary<(string, string), CipherProtocolOperation> operations = [];

    public Task<T> ExecuteAsync<T>(string accountId, string? operationId,
        Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        lock (gate)
        {
            var account = accounts.GetValueOrDefault(accountId) ?? CipherProtocolAccountData.Initial;
            var operation = operationId is null ? null : operations.GetValueOrDefault((accountId, operationId));
            var pending = account.PendingOperationId is { } id ? operations.GetValueOrDefault((accountId, id)) : null;
            var recoveredWager = false;
            if (CipherProtocolWagerHistory.NeedsRecovery(account))
            {
                var wager = CipherProtocolWagerHistory.RecoverLastWager(accountId, account, operations.Values);
                if (wager is not null) { account = account with { LastWagerCents = wager }; recoveredWager = true; }
            }
            var next = update(new(Clone(account), Clone(operation), Clone(pending)));
            if (next.Operation is { } saved)
            {
                if (operationId is null || saved.AccountId != accountId || saved.Request.OperationId != operationId)
                    throw new InvalidOperationException("The test store cannot change operation ownership.");
                operations[(accountId, operationId)] = Clone(saved);
            }
            if ((next.Account ?? (recoveredWager ? account : null)) is { } data) accounts[accountId] = Clone(data);
            return Task.FromResult(next.Value);
        }
    }

    // Serialize at the storage boundary so tests also exercise the production persistence contract.
    private static T Clone<T>(T value) => value is null ? value :
        JsonSerializer.Deserialize<T>(JsonSerializer.Serialize(value, CipherProtocolPaidContract.Json), CipherProtocolPaidContract.Json)!;
}
