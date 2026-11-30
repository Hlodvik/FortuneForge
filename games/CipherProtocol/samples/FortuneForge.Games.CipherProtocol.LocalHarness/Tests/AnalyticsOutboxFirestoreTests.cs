using System.Collections.Immutable;
using System.Text.Json;
using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Games.Slots;
using Google.Api.Gax;
using Google.Cloud.Firestore;
using Grpc.Core;
using Microsoft.Extensions.Options;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.LocalHarness.Tests;

public sealed class AnalyticsOutboxFirestoreTests
{
    private const string Account = LocalTestWallet.AccountId;

    [CipherAnalyticsFirestoreTheory]
    [InlineData("outcome_prepared")]
    [InlineData("settled")]
    public async Task Lost_journal_reply_recovers_one_atomic_settlement_outbox_and_participation_witness(string lostStatus)
    {
        var database = Database(); var store = new FirestoreCipherProtocolRoundStore(database);
        var wallet = new LocalTestWallet(); var request = new CipherProtocolSpinRequest(Guid.NewGuid().ToString("N"), 500);
        await Assert.ThrowsAsync<IOException>(() => Service(new LostReply(store, lostStatus), wallet, wallet)
            .SpinAsync(Account, request, default));
        var interrupted = await View(store, request);
        var outboxes = await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync();
        Assert.Equal(lostStatus == "settled" ? 1 : 0, outboxes.Count);
        var witnessBeforeRecovery = await Witness(database).GetSnapshotAsync();
        Assert.Equal(lostStatus == "settled", witnessBeforeRecovery.Exists);
        Assert.Equal(lostStatus == "settled" ? 1 : 0, interrupted.Account.State.Version);

        var service = Service(store, wallet, wallet, new ForbiddenRandom());
        var result = await service.SpinAsync(Account, request, default);
        var repeated = await service.SpinAsync(Account, request, default);
        Assert.Equal(JsonSerializer.Serialize(result), JsonSerializer.Serialize(repeated));
        var completed = await View(store, request);
        Assert.Null(completed.Account.PendingOperationId);
        Assert.Equal(1, completed.Account.State.Version);
        Assert.Equal("settled", completed.Operation!.Status);
        var outbox = Assert.Single((await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync()).Documents);
        Assert.Equal(CipherProtocolAnalytics.CanonicalGameId, outbox.GetValue<string>("gameId"));
        Assert.Equal(result.Outcome.SpinId.ToString("N"), outbox.GetValue<string>("roundId"));
        Assert.Equal("paid", outbox.GetValue<string>("mode"));
        Assert.Equal(500, outbox.GetValue<long>("wagerCents"));
        Assert.Equal(result.Outcome.WinCents, outbox.GetValue<long>("payoutCents"));
        // Firestore persists timestamps at microsecond precision; the signed receipt retains 100ns ticks.
        Assert.Equal(result.Wallet.SettledAtUtc.UtcDateTime.Ticks / 10, outbox.GetValue<Timestamp>("completedAt").ToDateTime().Ticks / 10);
        var operation = Assert.Single((await database.Collection(FirestoreCipherProtocolRoundStore.OperationsCollection).GetSnapshotAsync()).Documents);
        Assert.Equal(FirestoreCipherProtocolRoundStore.OperationsCollection, outbox.GetValue<string>("sourceCollection"));
        Assert.Equal(operation.Id, outbox.GetValue<string>("sourceDocumentId"));
        Assert.Equal(CipherProtocolPaidContract.HashText(operation.GetValue<string>("json")), operation.GetValue<string>("sha256"));
        var witness = await AssertWitness(database, result, outbox.UpdateTime);
        Assert.Equal(4, witness.ToDictionary().Count);
        var beforeReplay = witness.UpdateTime;
        await service.SpinAsync(Account, request, default);
        Assert.Equal(beforeReplay, (await Witness(database).GetSnapshotAsync()).UpdateTime);
        if (witnessBeforeRecovery.Exists) Assert.Equal(witnessBeforeRecovery.UpdateTime, beforeReplay);
        Assert.Single((await Witness(database).Parent.GetSnapshotAsync()).Documents);
        Assert.Single(wallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    [CipherAnalyticsFirestoreFact]
    public async Task Declined_reservation_emits_no_completed_round()
    {
        var database = Database(); var store = new FirestoreCipherProtocolRoundStore(database);
        var wallet = new LocalTestWallet(0);
        var request = new CipherProtocolSpinRequest(Guid.NewGuid().ToString("N"), 500);
        var failure = await Assert.ThrowsAsync<CipherProtocolRequestException>(() =>
            Service(store, wallet, new StaleBalance(), new ForbiddenRandom()).SpinAsync(Account, request, default));
        Assert.Equal("insufficient_funds", failure.Code);
        Assert.Equal("declined", (await View(store, request)).Operation!.Status);
        Assert.Empty((await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync()).Documents);
        Assert.False((await Witness(database).GetSnapshotAsync()).Exists);
        Assert.Empty(wallet.JournalEntries);
    }

    [CipherAnalyticsFirestoreFact]
    public async Task Invalid_completion_or_missing_account_progression_rolls_back_journal_and_outbox_together()
    {
        var database = Database(); var store = new FirestoreCipherProtocolRoundStore(database);
        var wallet = new LocalTestWallet(); var request = new CipherProtocolSpinRequest(Guid.NewGuid().ToString("N"), 500);
        await Assert.ThrowsAsync<IOException>(() => Service(new LostReply(store, "outcome_prepared"), wallet, wallet)
            .SpinAsync(Account, request, default));
        var operation = (await View(store, request)).Operation!;
        var outcome = operation.Outcome!;
        var receipt = await wallet.SettleAsync(Account, new(request.OperationId, operation.OutcomeSha256!, 0,
            outcome.WinCents, Phase: GameWalletSettlementPhase.CompleteReservation, ReservationSha256: operation.AdmissionSha256), default);
        var result = new CipherProtocolSpinResponse(request.OperationId, outcome.GameId, outcome.MathModelId,
            receipt.BalanceAfterCents, outcome, outcome.State, receipt);
        var forged = result with { BalanceCents = receipt.BalanceAfterCents + 1, Wallet = receipt with { BalanceAfterCents = receipt.BalanceAfterCents + 1 } };
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => store.ExecuteAsync(Account, request.OperationId,
            _ => new CipherProtocolStoreMutation<bool>(true, new(outcome.State, null),
                operation with { Status = "settled", Result = forged }), default));
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => store.ExecuteAsync(Account, request.OperationId,
            _ => new CipherProtocolStoreMutation<bool>(true, Operation: operation with { Status = "settled", Result = result }), default));
        var held = await View(store, request);
        Assert.Equal(0, held.Account.State.Version);
        Assert.Equal("outcome_prepared", held.Operation!.Status);
        Assert.Empty((await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync()).Documents);
        Assert.False((await Witness(database).GetSnapshotAsync()).Exists);
        await Service(store, wallet, wallet, new ForbiddenRandom()).SpinAsync(Account, request, default);
        Assert.Equal(1, (await View(store, request)).Account.State.Version);
        Assert.Single((await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync()).Documents);
        await AssertWitness(database, result);
        Assert.Single(wallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    [CipherAnalyticsFirestoreFact]
    public async Task Bonus_round_reports_zero_gross_wager_and_its_actual_settled_payout()
    {
        var database = Database(); var store = new FirestoreCipherProtocolRoundStore(database);
        var gadgets = Enumerable.Range(0, 5).Select(_ => new CipherProtocolGadgetState(null, 0, false)).ToImmutableArray();
        var before = new CipherProtocolState(5, CipherProtocolDefinition.MathModelId, new(8, 8, 500, 0, gadgets, []));
        await store.ExecuteAsync(Account, null, _ => new CipherProtocolStoreMutation<bool>(true, new(before, null)), default);
        var wallet = new LocalTestWallet(); var request = new CipherProtocolSpinRequest(Guid.NewGuid().ToString("N"), 500);
        var result = await Service(store, wallet, wallet, enabled: false).SpinAsync(Account, request, default);
        Assert.True(result.Outcome.IsBonusSpin);
        var outbox = Assert.Single((await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync()).Documents);
        Assert.Equal(0, outbox.GetValue<long>("wagerCents"));
        Assert.Equal(result.Outcome.WinCents, outbox.GetValue<long>("payoutCents"));
        Assert.Equal("paid", outbox.GetValue<string>("mode"));
        Assert.DoesNotContain(wallet.JournalEntries, entry => entry.AmountCents < 0);
        await AssertWitness(database, result, outbox.UpdateTime);
    }

    [CipherAnalyticsFirestoreFact]
    public async Task Settled_witness_merge_preserves_recency_and_provenance_without_backfilling_historical_replays()
    {
        var database = Database(); var store = new FirestoreCipherProtocolRoundStore(database);
        var wallet = new LocalTestWallet(); var service = Service(store, wallet, wallet);
        var playedAt = Timestamp.FromDateTime(DateTime.UtcNow.AddDays(-1));
        await Witness(database).SetAsync(new Dictionary<string, object>
            { ["playedAt"] = playedAt, ["experienceProvenance"] = new[] { "accepted-activity" } });
        var storedRecency = (await Witness(database).GetSnapshotAsync()).GetValue<Timestamp>("playedAt");
        var request = new CipherProtocolSpinRequest(Guid.NewGuid().ToString("N"), 500);
        var result = await service.SpinAsync(Account, request, default);
        var witness = await AssertWitness(database, result);
        Assert.Equal(storedRecency, witness.GetValue<Timestamp>("playedAt"));
        Assert.Equal(new[] { "accepted-activity" }, witness.GetValue<string[]>("experienceProvenance"));
        // A historical settled journal may predate capture; replay must not fabricate a new commit witness.
        await Witness(database).DeleteAsync();
        var replay = await service.SpinAsync(Account, request, default);
        Assert.Equal(JsonSerializer.Serialize(result), JsonSerializer.Serialize(replay));
        Assert.False((await Witness(database).GetSnapshotAsync()).Exists);
        Assert.Single((await database.Collection(GameAnalyticsOutbox.CollectionName).GetSnapshotAsync()).Documents);
        Assert.Single(wallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    private static DocumentReference Witness(FirestoreDb database) => database.Collection("catalogPlayerActivity")
        .Document(GameSecurityEventDocuments.Hash(Account)).Collection("games").Document(CipherProtocolAnalytics.CanonicalGameId);
    private static async Task<DocumentSnapshot> AssertWitness(FirestoreDb database, CipherProtocolSpinResponse result, Timestamp? commitTime = null)
    {
        var witness = await Witness(database).GetSnapshotAsync();
        Assert.True(witness.Exists);
        Assert.True(witness.GetValue<bool>("hasPlayed"));
        Assert.Equal(1L, witness.GetValue<long>("experienceSchemaVersion"));
        Assert.Equal(AcceptedGameParticipationDocuments.CaptureVersion, witness.GetValue<string>("experienceCaptureVersion"));
        Assert.Equal(result.Wallet.SettledAtUtc.UtcDateTime.Ticks / 10, witness.GetValue<Timestamp>("experienceObservedAt").ToDateTime().Ticks / 10);
        if (commitTime is { } committed) Assert.Equal(committed, witness.UpdateTime);
        return witness;
    }

    private static CipherProtocolRoundService Service(ICipherProtocolRoundStore store, IGameWalletClient wallet,
        IGameWalletAccountReader reader, IGameRandomSource? random = null, bool enabled = true) =>
        new(store, new CipherProtocolEngine(random ?? new ZeroRandom()), wallet, reader,
            Options.Create(new CipherProtocolPaidOptions { AllowNewPaidRounds = enabled }), TimeProvider.System);
    private static Task<CipherProtocolStoreView> View(ICipherProtocolRoundStore store, CipherProtocolSpinRequest request) =>
        store.ExecuteAsync(Account, request.OperationId, view => new CipherProtocolStoreMutation<CipherProtocolStoreView>(view), default);
    private static FirestoreDb Database() => new FirestoreDbBuilder
    {
        ProjectId = "demo-cipher-analytics-" + Guid.NewGuid().ToString("N"),
        Endpoint = Environment.GetEnvironmentVariable("FIRESTORE_EMULATOR_HOST"),
        ChannelCredentials = ChannelCredentials.Insecure, EmulatorDetection = EmulatorDetection.None
    }.Build();
    private sealed class ZeroRandom : IGameRandomSource { public int Next(int maximumExclusive) => 0; }
    private sealed class ForbiddenRandom : IGameRandomSource
    { public int Next(int maximumExclusive) => throw new Xunit.Sdk.XunitException("Recovery must reuse the committed outcome."); }
    private sealed class StaleBalance : IGameWalletAccountReader
    { public Task<GameWalletAccountState> GetStateAsync(string account, CancellationToken token) => Task.FromResult(new GameWalletAccountState(0, 100_000)); }
    private sealed class LostReply(ICipherProtocolRoundStore inner, string status) : ICipherProtocolRoundStore
    {
        public async Task<T> ExecuteAsync<T>(string account, string? operation,
            Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update, CancellationToken token)
        {
            var lost = false;
            var value = await inner.ExecuteAsync(account, operation, view =>
            {
                var mutation = update(view); lost = mutation.Operation?.Status == status; return mutation;
            }, token);
            if (lost) throw new IOException("Isolated lost committed journal reply.");
            return value;
        }
    }
}

internal static class CipherAnalyticsFirestoreEnvironment
{
    internal static string? SkipReason()
    {
        var host = Environment.GetEnvironmentVariable("FIRESTORE_EMULATOR_HOST");
        if (string.IsNullOrWhiteSpace(host)) return "Requires an isolated loopback Firestore emulator.";
        if (!Uri.TryCreate("http://" + host, UriKind.Absolute, out var endpoint) || !endpoint.IsLoopback)
            throw new InvalidOperationException("Analytics tests must never access a real database.");
        return null;
    }
}
internal sealed class CipherAnalyticsFirestoreFactAttribute : FactAttribute
{ public CipherAnalyticsFirestoreFactAttribute() => Skip = CipherAnalyticsFirestoreEnvironment.SkipReason(); }
internal sealed class CipherAnalyticsFirestoreTheoryAttribute : TheoryAttribute
{ public CipherAnalyticsFirestoreTheoryAttribute() => Skip = CipherAnalyticsFirestoreEnvironment.SkipReason(); }
