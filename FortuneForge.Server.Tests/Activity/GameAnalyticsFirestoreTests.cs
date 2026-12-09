using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Server.Activity;
using FortuneForge.Server.Admin.Operations;
using FortuneForge.Server.Catalog;
using FortuneForge.Server.RoundAudit;
using FortuneForge.Server.Tests.Blackjack.Table;
using FortuneForge.Server.Tests.Catalog;
using Google.Cloud.Firestore;
using Microsoft.Extensions.Options;
using Xunit;

namespace FortuneForge.Server.Tests.Activity;

[Collection("Blackjack table Firestore emulator")]
public sealed class GameAnalyticsFirestoreTests(BlackjackTableFirestoreEmulatorFixture fixture)
{
    private sealed class Clock(DateTime now) : TimeProvider
    {
        internal DateTime Now = now;
        public override DateTimeOffset GetUtcNow() => new(Now);
    }

    [Fact]
    public async Task Native_paid_settlements_update_catalogue_popularity_and_recency_once_across_concurrent_retries()
    {
        var db = Database(); var clock = new Clock(GameAnalyticsTests.Now); var store = new FirestoreGameAnalyticsStore(db, clock);
        var activity = new FirestoreGameActivityStore(db);
        var value = GameAnalyticsTests.Settlement(game: CipherProtocolAnalytics.CanonicalGameId) with
            { StartedAtUtc = GameAnalyticsTests.Now.AddMinutes(-6), CompletedAtUtc = GameAnalyticsTests.Now.AddMinutes(-5) };
        await store.WriteOutboxAsync(value, default);
        var source = db.Collection(GameAnalyticsOutbox.CollectionName).Document(GameAnalyticsCatalog.Create(value)!.Id);
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => store.ProjectAsync(source, default)));
        await store.WriteOutboxAsync(value with { SourceCollection = "redeliveredEvidence" }, default);
        Assert.Equal(1, await store.ProcessPendingAsync(100, default));
        Assert.Equal(new RecentGameActivity(value.GameId, value.CompletedAtUtc), Assert.Single(await activity.ReadAsync("alice", default)));
        Assert.Empty(await activity.ReadAsync("bob", default));
        Assert.Equal(1, (await db.Collection("catalogGamePopularity").Document(value.GameId).GetSnapshotAsync()).GetValue<long>("playCount"));
        Assert.Equal(value.CompletedAtUtc, (await db.Document("catalogGamePopularityMetadata/tracking").GetSnapshotAsync())
            .GetValue<Timestamp>("startedAt").ToDateTime());

        await store.WriteOutboxAsync(value with { RoundId = "second-round", CompletedAtUtc = GameAnalyticsTests.Now }, default);
        Assert.Equal(1, await store.ProcessPendingAsync(100, default));
        Assert.Equal(GameAnalyticsTests.Now, Assert.Single(await activity.ReadAsync("alice", default)).PlayedAtUtc);
        using var catalogue = new CatalogPopularityService(new FirestoreCatalogPopularityStore(db), clock);
        Assert.Equal(2, Assert.Single((await catalogue.GetAsync(default)).Games, game => game.Id == value.GameId).PlayCount);
        Assert.Equal(2, (await store.ReadAsync("alltime", null, "alice", default)).Totals.HumanRounds);
    }

    [Fact]
    public async Task Legacy_settlement_projection_does_not_repeat_already_recorded_accepted_play()
    {
        var db = Database(); var store = new FirestoreGameAnalyticsStore(db, new Clock(GameAnalyticsTests.Now));
        var value = GameAnalyticsTests.Settlement();
        await new FirestoreGameActivityStore(db).RecordAsync(value.UserId, new(value.GameId, value.RoundId, "accepted-wager"), value.CompletedAtUtc, default);
        await store.WriteOutboxAsync(value, default);
        var source = db.Collection(GameAnalyticsOutbox.CollectionName).Document(GameAnalyticsCatalog.Create(value)!.Id);
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => store.ProjectAsync(source, default)));
        await store.WriteOutboxAsync(value, default);
        await store.ProcessPendingAsync(100, default);
        Assert.Equal(1, (await db.Collection("catalogGamePopularity").Document(value.GameId).GetSnapshotAsync()).GetValue<long>("playCount"));
        Assert.Equal(1, (await store.ReadAsync("alltime", null, value.UserId, default)).Totals.HumanRounds);
    }

    [Theory]
    [InlineData("practice")]
    [InlineData("free")]
    [InlineData("non-human")]
    [InlineData("invalid")]
    public async Task Native_non_paid_non_human_and_invalid_sources_never_create_popularity(string kind)
    {
        var db = Database(); var store = new FirestoreGameAnalyticsStore(db, new Clock(GameAnalyticsTests.Now));
        var value = GameAnalyticsTests.Settlement(game: CipherProtocolAnalytics.CanonicalGameId,
            mode: kind is "practice" or "free" ? kind : "paid");
        var source = GameAnalyticsCatalog.Create(value)!;
        if (kind == "non-human") source.Fields["isHuman"] = false;
        if (kind == "invalid") source.Fields["mode"] = "unknown";
        var reference = db.Collection(GameAnalyticsOutbox.CollectionName).Document(source.Id);
        await reference.SetAsync(source.Fields);
        await store.ProjectAsync(reference, default);
        Assert.False((await reference.GetSnapshotAsync()).GetValue<bool>("pending"));
        Assert.False((await db.Collection("catalogGamePopularity").Document(value.GameId).GetSnapshotAsync()).Exists);
        Assert.False((await db.Document("catalogGamePopularityMetadata/tracking").GetSnapshotAsync()).Exists);
        Assert.Empty(await new FirestoreGameActivityStore(db).ReadAsync(value.UserId, default));
    }

    [Fact]
    public async Task Registered_slot_projects_once_and_forged_unknown_game_is_quarantined()
    {
        var db = Database(); var store = new FirestoreGameAnalyticsStore(db, new Clock(GameAnalyticsTests.Now));
        var value = GameAnalyticsTests.Settlement(game: CipherProtocolAnalytics.CanonicalGameId, wager: 500, payout: 1250);
        await store.WriteOutboxAsync(value, default);
        Assert.Equal(1, await store.ProcessPendingAsync(100, default));
        await store.WriteOutboxAsync(value, default); // Re-delivery cannot count another round.
        Assert.Equal(1, await store.ProcessPendingAsync(100, default));
        var report = await store.ReadAsync("alltime", null, "alice", default);
        var game = Assert.Single(report.Games, item => item.GameId == value.GameId);
        Assert.Equal(1, game.Metrics.HumanRounds);
        Assert.Equal(1, game.Metrics.PaidRounds);
        Assert.Equal(500, game.Metrics.WagerCents);
        Assert.Equal(1250, game.Metrics.PayoutCents);

        var forged = GameAnalyticsCatalog.Create(value with { RoundId = "forged-round" })!;
        forged.Fields["gameId"] = "unregistered-slot";
        var source = db.Collection(GameAnalyticsOutbox.CollectionName).Document(forged.Id);
        await source.CreateAsync(forged.Fields);
        Assert.Equal(1, await store.ProcessPendingAsync(100, default));
        var rejected = await source.GetSnapshotAsync();
        Assert.Equal("invalid-source-contract", rejected.GetValue<string>("projectionError"));
        Assert.True(rejected.GetValue<bool>("reviewRequired"));
        Assert.False(rejected.GetValue<bool>("pending"));
        Assert.Equal(1, (await store.ReadAsync("alltime", null, null, default)).Totals.HumanRounds);
        Assert.Single((await db.Collection("gameAnalyticsParticipations").GetSnapshotAsync()).Documents);
        var audits = new FirestoreGameRoundAuditStore(db, Options.Create(new AdminOperationsOptions
            { CursorSigningKey = "analytics-test-cursor-signing-key-over-32-characters" }));
        Assert.Empty((await audits.ListAsync(value.GameId, null, 10, null, default)).Items);
        await Assert.ThrowsAsync<AdminOperationsQueryException>(() => audits.ListAsync("unregistered-slot", null, 10, null, default));
    }

    [Fact]
    public async Task Projection_counts_human_participations_and_unique_rounds_separately_and_never_double_counts_retries()
    {
        var db = Database(); var clock = new Clock(GameAnalyticsTests.Now); var store = new FirestoreGameAnalyticsStore(db, clock);
        var alice = GameAnalyticsTests.Settlement(); var bob = GameAnalyticsTests.Settlement("bob", wager: 300, payout: 100);
        await store.WriteOutboxAsync(alice, default); await store.WriteOutboxAsync(bob, default);
        Assert.Equal(2, await store.ProcessPendingAsync(100, default));
        foreach (var period in new[] { "day", "week", "month", "alltime" })
        {
            var global = await store.ReadAsync(period, null, null, default);
            Assert.Equal(new GameAnalyticsMetrics(2, 1, 2, 0, 0, 2, 0, 400, 400, 200, 200), global.Totals);
            Assert.Equal(CatalogContract.AnalyticsProjectionIds, global.Games.Select(game => game.GameId).ToArray());
            Assert.Equal(CatalogContract.AnalyticsProjectionIds.Count, global.Games.Select(game => game.GameId).Distinct(StringComparer.Ordinal).Count());
            Assert.Equal(global.Totals, global.Games.Single(game => game.GameId == "blackjack").Metrics);
            var player = await store.ReadAsync(period, null, "alice", default);
            Assert.Equal(new GameAnalyticsMetrics(1, 1, 1, 0, 0, 1, 0, 100, 300, 200, 0), player.Totals);
        }
        // Simulate a replayed source delivery after the first projection committed.
        await store.WriteOutboxAsync(alice, default); await store.ProcessPendingAsync(100, default);
        Assert.Equal(2, (await store.ReadAsync("alltime", null, null, default)).Totals.HumanRounds);
        Assert.Equal(2, (await db.Collection("gameAnalyticsParticipations").GetSnapshotAsync()).Count);
        Assert.Single((await db.Collection("gameAnalyticsRounds").GetSnapshotAsync()).Documents);
        Assert.NotNull((await store.ReadAsync("alltime", null, "alice", default)).TrackingStartedAtUtc);
    }

    [Fact]
    public async Task Free_solitaire_competitive_solitaire_and_mines_keep_separate_round_identities_and_money_semantics()
    {
        var db = Database(); var store = new FirestoreGameAnalyticsStore(db, new Clock(GameAnalyticsTests.Now));
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(round: "same-round", game: "free-solitaire", mode: "free", wager: null, payout: null), default);
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(round: "same-round", game: "solitaire", wager: 100, payout: 300), default);
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(round: "same-round", game: "mines", wager: 200, payout: 0), default);
        Assert.Equal(3, await store.ProcessPendingAsync(100, default));
        foreach (var user in new string?[] { null, "alice" })
        {
            var report = await store.ReadAsync("alltime", null, user, default);
            Assert.Equal(CatalogContract.AnalyticsProjectionIds, report.Games.Select(game => game.GameId).ToArray());
            Assert.Equal(new GameAnalyticsMetrics(3, 3, 2, 0, 1, 2, 0, 300, 300, 200, 200), report.Totals);
            Assert.Equal(new GameAnalyticsMetrics(1, 1, 0, 0, 1), report.Games.Single(game => game.GameId == "free-solitaire").Metrics);
            Assert.Equal(new GameAnalyticsMetrics(1, 1, 1, 0, 0, 1, 0, 100, 300, 200, 0), report.Games.Single(game => game.GameId == "solitaire").Metrics);
            Assert.Equal(new GameAnalyticsMetrics(1, 1, 1, 0, 0, 1, 0, 200, 0, 0, 200), report.Games.Single(game => game.GameId == "mines").Metrics);
            Assert.Equal(new[] { "free-solitaire", "mines", "solitaire" },
                report.Games.Where(game => game.Metrics.HumanRounds != 0).Select(game => game.GameId).ToArray());
        }
        Assert.Equal(3, (await db.Collection("gameAnalyticsRounds").GetSnapshotAsync()).Count);
        Assert.Equal(3, (await db.Collection("gameAnalyticsParticipations").GetSnapshotAsync()).Count);
    }

    [Fact]
    public async Task Free_and_practice_scores_never_become_real_money_unknown_paid_amounts_remain_unknown()
    {
        var db = Database(); var store = new FirestoreGameAnalyticsStore(db, new Clock(GameAnalyticsTests.Now));
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(game: "craps", mode: "practice", wager: 10000, payout: 90000), default);
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(round: "free", game: "2048", mode: "free", wager: null, payout: null), default);
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(round: "unknown", game: "hearts", wager: null, payout: null), default);
        await store.ProcessPendingAsync(100, default);
        var report = await store.ReadAsync("alltime", null, "alice", default);
        Assert.Equal(new GameAnalyticsMetrics(3, 3, 1, 1, 1, 0, 1), report.Totals);
        Assert.Equal(1, report.Games.Single(game => game.GameId == "craps").Metrics.PracticeRounds);
        Assert.Equal(1, report.Games.Single(game => game.GameId == "2048").Metrics.FreeRounds);
        Assert.Equal(1, report.Games.Single(game => game.GameId == "hearts").Metrics.UnknownMoneyRounds);
    }

    [Fact]
    public async Task Concurrent_projection_is_atomic_and_bad_sources_are_quarantined_without_blocking_good_sources()
    {
        var db = Database(); var store = new FirestoreGameAnalyticsStore(db, new Clock(GameAnalyticsTests.Now));
        var value = GameAnalyticsTests.Settlement(); var source = GameAnalyticsOutbox.Create(value)!;
        var reference = db.Collection(GameAnalyticsOutbox.CollectionName).Document(source.Id);
        await reference.SetAsync(source.Fields);
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => store.ProjectAsync(reference, default)));
        Assert.Equal(1, (await store.ReadAsync("alltime", null, "alice", default)).Totals.HumanRounds);
        var invalid = GameAnalyticsOutbox.Create(value with { RoundId = "bad" })!; invalid.Fields["mode"] = "not-a-mode";
        var invalidReference = db.Collection(GameAnalyticsOutbox.CollectionName).Document(invalid.Id);
        await invalidReference.SetAsync(invalid.Fields);
        await store.WriteOutboxAsync(value with { RoundId = "second" }, default);
        Assert.Equal(2, await store.ProcessPendingAsync(100, default));
        var quarantined = await invalidReference.GetSnapshotAsync();
        Assert.True(quarantined.GetValue<bool>("reviewRequired")); Assert.False(quarantined.GetValue<bool>("pending"));
        Assert.Equal(2, (await store.ReadAsync("alltime", null, "alice", default)).Totals.HumanRounds);
    }

    [Fact]
    public async Task Presence_counts_distinct_humans_per_game_expires_and_old_tabs_cannot_clear_new_tabs()
    {
        var db = Database(); var clock = new Clock(GameAnalyticsTests.Now); var store = new FirestoreGameAnalyticsStore(db, clock);
        await Account(db, "alice"); await Account(db, "bob"); await Account(db, "bot", true);
        await store.TouchPresenceAsync("alice", "blackjack", "tab-one", true, default);
        clock.Now = clock.Now.AddSeconds(25);
        await store.TouchPresenceAsync("alice", "blackjack", "tab-two", true, default);
        await store.TouchPresenceAsync("alice", "blackjack", "tab-one", false, default);
        await store.TouchPresenceAsync("bob", "mines", "tab-three", true, default);
        await store.TouchPresenceAsync("bot", "mines", "tab-bot", true, default);
        await store.TouchPresenceAsync("missing", "mines", "tab-missing", true, default);
        var global = await store.ReadAsync("day", null, null, default);
        Assert.Equal(2, global.CurrentPlayers); Assert.Equal(1, global.Games.Single(game => game.GameId == "blackjack").CurrentPlayers);
        Assert.Equal(1, global.Games.Single(game => game.GameId == "mines").CurrentPlayers);
        Assert.Equal(0, global.Totals.ObservedActiveMilliseconds); // time is durably pending until a batch flush
        Assert.Equal(1, (await store.ReadAsync("day", null, "alice", default)).CurrentPlayers);
        Assert.Equal(0, (await store.ReadAsync("day", null, "missing", default)).CurrentPlayers);
        await store.TouchPresenceAsync("alice", "blackjack", "tab-two", false, default);
        Assert.Equal(0, (await store.ReadAsync("day", null, "alice", default)).CurrentPlayers);
        Assert.Equal(25000, (await store.ReadAsync("day", null, "alice", default)).Totals.ObservedActiveMilliseconds);
        // Global snapshots deliberately cache for ten seconds and expose their as-of time.
        Assert.Equal(global.PresenceAsOfUtc, (await store.ReadAsync("day", null, null, default)).PresenceAsOfUtc);
        clock.Now = clock.Now.AddSeconds(91);
        Assert.Equal(0, (await store.ReadAsync("day", null, null, default)).CurrentPlayers);
    }

    [Fact]
    public async Task Observed_time_splits_utc_day_month_and_week_boundaries_and_never_counts_idle_lease_tail()
    {
        var db = Database(); var clock = new Clock(new DateTime(2026, 10, 31, 23, 59, 50, DateTimeKind.Utc));
        var store = new FirestoreGameAnalyticsStore(db, clock); await Account(db, "alice");
        await store.TouchPresenceAsync("alice", "mines", "tab-one", true, default);
        clock.Now = clock.Now.AddSeconds(25); await store.TouchPresenceAsync("alice", "mines", "tab-one", true, default);
        await store.TouchPresenceAsync("alice", "mines", "tab-one", false, default);
        Assert.Equal(10000, (await store.ReadAsync("day", "2026-10-31", "alice", default)).Totals.ObservedActiveMilliseconds);
        Assert.Equal(15000, (await store.ReadAsync("day", "2026-11-01", "alice", default)).Totals.ObservedActiveMilliseconds);
        Assert.Equal(10000, (await store.ReadAsync("month", "2026-10", "alice", default)).Totals.ObservedActiveMilliseconds);
        Assert.Equal(15000, (await store.ReadAsync("month", "2026-11", "alice", default)).Totals.ObservedActiveMilliseconds);
        Assert.Equal(25000, (await store.ReadAsync("alltime", null, "alice", default)).Totals.ObservedActiveMilliseconds);
        clock.Now = clock.Now.AddSeconds(70); await store.TouchPresenceAsync("alice", "mines", "tab-one", true, default);
        Assert.Equal(25000, (await store.ReadAsync("alltime", null, "alice", default)).Totals.ObservedActiveMilliseconds);
        await store.WriteOutboxAsync(GameAnalyticsTests.Settlement(game: "mines"), default); await store.ProcessPendingAsync(100, default);
        var combined = await store.ReadAsync("alltime", null, "alice", default);
        Assert.Equal(25000, combined.Totals.ObservedActiveMilliseconds); Assert.Equal(1, combined.Totals.PaidRounds);
    }

    [Fact]
    public async Task Presence_batches_are_durable_flush_after_restart_and_switch_and_do_not_write_aggregates_every_heartbeat()
    {
        var db = Database(); var clock = new Clock(GameAnalyticsTests.Now); var store = new FirestoreGameAnalyticsStore(db, clock);
        await Account(db, "alice");
        await store.TouchPresenceAsync("alice", "mines", "tab-one", true, default);
        for (var tick = 0; tick < 4; tick++)
        {
            clock.Now = clock.Now.AddSeconds(25);
            await store.TouchPresenceAsync("alice", "mines", "tab-one", true, default);
        }
        Assert.Empty((await db.Collection(FirestoreGameAnalyticsStore.Buckets).GetSnapshotAsync()).Documents);
        var persisted = await db.Collection(FirestoreGameAnalyticsStore.Presence).Document(GameAnalyticsOutbox.Hash("alice")).GetSnapshotAsync();
        Assert.Equal(100000, persisted.GetValue<Dictionary<string, long>>("pendingTime").Values.Sum());
        Assert.Equal(0, await store.FlushPendingPresenceAsync(100, default));
        // A browser/server disappearance loses no already-observed interval.
        clock.Now = clock.Now.AddMinutes(4); store = new FirestoreGameAnalyticsStore(db, clock);
        Assert.Equal(1, await store.FlushPendingPresenceAsync(100, default));
        Assert.Equal(0, await store.FlushPendingPresenceAsync(100, default));
        Assert.Equal(100000, (await store.ReadAsync("alltime", null, "alice", default)).Totals.ObservedActiveMilliseconds);
        await store.TouchPresenceAsync("alice", "mines", "tab-two", true, default);
        clock.Now = clock.Now.AddSeconds(25); await store.TouchPresenceAsync("alice", "mines", "tab-two", true, default);
        await store.TouchPresenceAsync("alice", "blackjack", "tab-three", true, default);
        Assert.Equal(125000, (await store.ReadAsync("alltime", null, "alice", default)).Totals.ObservedActiveMilliseconds);
        Assert.Equal(125000, (await store.ReadAsync("alltime", null, "alice", default)).Games.Single(game => game.GameId == "mines").Metrics.ObservedActiveMilliseconds);
    }

    private static Task Account(FirestoreDb db, string user, bool bot = false) => db.Collection("users").Document(user)
        .SetAsync(new Dictionary<string, object> { ["profileTags"] = bot ? new[] { "bot" } : new[] { "player" } });
    private FirestoreDb Database() => new FirestoreDbBuilder
    {
        ProjectId = "demo-analytics-" + Guid.NewGuid().ToString("N"), Endpoint = fixture.Endpoint,
        ChannelCredentials = Grpc.Core.ChannelCredentials.Insecure, EmulatorDetection = Google.Api.Gax.EmulatorDetection.None,
    }.Build();
}
