using System.Text.Json;
using FortuneForge.Server.Games.Hearts;
using Google.Cloud.Firestore;
using Grpc.Core;
using Grpc.Core.Interceptors;
using Grpc.Net.Client;
using Xunit;

namespace FortuneForge.Server.Tests.Games.Hearts;

public sealed partial class PaidHeartsFirestoreTests
{
    [Fact]
    public async Task House_confirmation_between_join_discovery_and_mutation_still_admits_the_human_to_that_table_once()
    {
        var (db, store, roster) = Create();
        await Seed(db, "alice"); await Seed(db, "bruno");
        var queued = await store.JoinAsync("alice", "Alice", 1m, "alice-entry", Start, default);
        var endpoint = new Uri("http://" + Environment.GetEnvironmentVariable("FIRESTORE_EMULATOR_HOST"));
        Assert.True(endpoint.IsLoopback);
        using var channel = GrpcChannel.ForAddress(endpoint);
        var boundary = new BeforeFirstTransaction(async () =>
        {
            await store.PlayHouseAsync("alice", queued.Queue!.MatchId, queued.Version, "house", Start.AddSeconds(5), default);
        });
        var client = new Google.Cloud.Firestore.V1.FirestoreClientBuilder { CallInvoker = channel.Intercept(boundary) }.Build();
        var racingDatabase = FirestoreDb.Create(db.ProjectId, client);
        var incoming = PaidHeartsTestStore.Create(racingDatabase, roster);

        var joined = await incoming.JoinAsync("bruno", "Bruno", 1m, "bruno-entry", Start.AddSeconds(5), default);
        Assert.True(boundary.Reached);
        Assert.Equal("match", joined.Kind);
        Assert.Equal(queued.Queue!.MatchId, joined.Table!.Match.MatchId.ToString("N"));
        var table = await Stored(db, queued.Queue.MatchId);
        Assert.Equal(4, table.Players.Count);
        Assert.Equal(2, table.Players.Count(player => player.IsAccountBacked));
        Assert.Contains(table.Players, player => player.UserId == "bruno");
        Assert.Equal(4m, joined.Table.PotCredits);
        Assert.Equal(99m, await Credits(db, "alice"));
        Assert.Equal(99m, await Credits(db, "bruno"));
        Assert.Single((await db.Collection("heartsPaidMatches").GetSnapshotAsync()).Documents);
        Assert.Equal(2, (await db.Collection(FirestorePaidHeartsStore.WalletJournalCollection).GetSnapshotAsync()).Count);
        var funding = await db.Collection("heartsPaidFunding").Document(table.Id).GetSnapshotAsync();
        Assert.Equal(200L, funding.GetValue<long>("humanEntryCents"));
        Assert.Equal(200L, funding.GetValue<long>("houseFundedEntryCents"));
        Assert.Equal(400L, funding.GetValue<long>("grossPoolCents"));
        var transfer = Assert.Single((await db.Collection("heartsPaidFundingTransfers").GetSnapshotAsync()).Documents);
        var replay = await incoming.JoinAsync("bruno", "Bruno", 1m, "bruno-entry", Start.AddSeconds(6), default);
        Assert.Equal(JsonSerializer.Serialize(joined, Json), JsonSerializer.Serialize(replay, Json));
        Assert.Equal(99m, await Credits(db, "bruno"));
        Assert.Equal(transfer.UpdateTime, (await transfer.Reference.GetSnapshotAsync()).UpdateTime);
        Assert.Equal(2, (await db.Collection(FirestorePaidHeartsStore.WalletJournalCollection).GetSnapshotAsync()).Count);
        Assert.Empty((await db.Collection(FirestorePaidHeartsStore.LocksCollection).GetSnapshotAsync()).Documents);
        Assert.Equal(0, roster.Reservations);
    }

    // Pause the incoming client's first real transaction so the other paid command
    // commits at the old discovery/prepare boundary. Outcomes and funds use the normal store.
    private sealed class BeforeFirstTransaction(Func<Task> before) : Interceptor
    {
        private int reached;
        internal bool Reached => Volatile.Read(ref reached) != 0;

        public override AsyncUnaryCall<TResponse> AsyncUnaryCall<TRequest, TResponse>(TRequest request,
            ClientInterceptorContext<TRequest, TResponse> context, AsyncUnaryCallContinuation<TRequest, TResponse> continuation)
        {
            if (context.Method.Name != "BeginTransaction" || Interlocked.CompareExchange(ref reached, 1, 0) != 0)
                return continuation(request, context);
            var started = StartAsync();
            return new(ResponseAsync(), HeadersAsync(), () => started.GetAwaiter().GetResult().GetStatus(),
                () => started.GetAwaiter().GetResult().GetTrailers(), () =>
                {
                    if (started.IsCompletedSuccessfully) started.Result.Dispose();
                });

            async Task<AsyncUnaryCall<TResponse>> StartAsync()
            {
                await before();
                return continuation(request, context);
            }
            async Task<TResponse> ResponseAsync() => await (await started).ResponseAsync;
            async Task<Metadata> HeadersAsync() => await (await started).ResponseHeadersAsync;
        }
    }
}
