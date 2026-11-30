using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Server.Activity;
using FortuneForge.Server.GameReports;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace FortuneForge.Server.Tests.Activity;

public sealed class GameAnalyticsTests
{
    internal static readonly DateTime Now = new(2026, 10, 26, 12, 0, 0, DateTimeKind.Utc);
    internal static GameAnalyticsSettlement Settlement(string user = "alice", string round = "round-1", string game = "blackjack", string mode = "paid", long? wager = 100, long? payout = 300) =>
        new(game, round, user, mode, true, Now, Now.AddMinutes(-1), wager, payout, "realResults", round);

    [Fact]
    public void Outbox_identity_is_round_participant_based_not_delivery_or_source_based()
    {
        var value = Settlement(); var original = GameAnalyticsOutbox.Create(value)!;
        Assert.Equal(original.Id, GameAnalyticsOutbox.Create(value with { SourceCollection = "anotherEvidence", SourceDocumentId = "different" })!.Id);
        Assert.NotEqual(original.Id, GameAnalyticsOutbox.Create(value with { UserId = "bob" })!.Id);
        Assert.NotEqual(original.Id, GameAnalyticsOutbox.Create(value with { Mode = "practice" })!.Id);
        Assert.Equal(original.Fields["roundKey"], GameAnalyticsOutbox.Create(value with { UserId = "bob" })!.Fields["roundKey"]);
        Assert.Null(GameAnalyticsOutbox.Create(value with { IsHuman = false }));
        Assert.Contains("empty-slots-game", GameAnalyticsOutbox.GameIds);
        foreach (var game in GameAnalyticsOutbox.GameIds) Assert.NotNull(GameAnalyticsOutbox.Create(value with { GameId = game }));
    }

    [Fact]
    public void Outbox_requires_explicit_mode_actual_utc_order_and_known_or_unknown_gross_money()
    {
        var value = Settlement();
        foreach (var invalid in new[] { value with { GameId = "fake" }, value with { Mode = "unknown" }, value with { RoundId = "" },
                     value with { WagerCents = -1 }, value with { PayoutCents = null }, value with { CompletedAtUtc = DateTime.SpecifyKind(Now, DateTimeKind.Local) },
                     value with { StartedAtUtc = Now.AddSeconds(1) }, value with { SourceDocumentId = "" } })
            Assert.Throws<ArgumentException>(() => GameAnalyticsOutbox.Create(invalid));
        Assert.NotNull(GameAnalyticsOutbox.Create(value with { WagerCents = null, PayoutCents = null, StartedAtUtc = null }));
    }

    [Fact]
    public void Release_registration_preserves_legacy_outboxes_and_rejects_unknown_canonical_ids()
    {
        foreach (var id in GameAnalyticsOutbox.GameIds)
        {
            var value = Settlement(game: id);
            var legacy = GameAnalyticsOutbox.Create(value)!;
            var registered = GameAnalyticsCatalog.Create(value)!;
            Assert.Equal(legacy.Id, registered.Id);
            Assert.Equal(legacy.Fields, registered.Fields);
        }
        var added = Settlement(game: CipherProtocolAnalytics.CanonicalGameId);
        Assert.DoesNotContain(added.GameId, GameAnalyticsOutbox.GameIds);
        Assert.Throws<ArgumentException>(() => GameAnalyticsOutbox.Create(added));
        Assert.NotNull(GameAnalyticsCatalog.Create(added));
        Assert.DoesNotContain("asteroids", GameAnalyticsCatalog.GameIds);
        Assert.DoesNotContain("flappy", GameAnalyticsCatalog.GameIds);
        Assert.DoesNotContain("snake", GameAnalyticsCatalog.GameIds);
        Assert.DoesNotContain("horse-flight", GameAnalyticsCatalog.GameIds);
        Assert.Throws<ArgumentException>(() => GameAnalyticsCatalog.Create(added with { GameId = "unregistered-slot" }));
        Assert.Throws<ArgumentException>(() => GameAnalyticsCatalog.Create(added with { Mode = "invented" }));
    }

    [Fact]
    public async Task Presence_accepts_registered_identity_but_preserves_origin_security_and_unknown_rejection()
    {
        using var services = new ServiceCollection().AddSingleton<IOptions<GameReportsOptions>>(
            Options.Create(new GameReportsOptions())).BuildServiceProvider();
        var controller = new GamePresenceController(services)
        { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
        Assert.IsType<BadRequestObjectResult>(await controller.Update(new("unregistered-slot", "session-one", true), default));
        var protectedWrite = Assert.IsType<ObjectResult>(await controller.Update(
            new(CipherProtocolAnalytics.CanonicalGameId, "session-one", true), default));
        Assert.Equal(403, protectedWrite.StatusCode);
    }

    [Theory]
    [InlineData("day", "2026-10-26", "day:20261026", "2026-10-27")]
    [InlineData("week", "2026-11-01", "week:20261026", "2026-11-02")]
    [InlineData("week", "2027-01-01", "week:20261228", "2027-01-04")]
    [InlineData("month", "2026-10", "month:20261001", "2026-11-01")]
    public void Periods_are_explicit_utc_calendar_buckets(string kind, string date, string key, string end)
    {
        var period = GameAnalyticsPeriods.Resolve(kind, date, Now);
        Assert.Equal(key, period.Key); Assert.Equal(end, period.EndUtc!.Value.ToString("yyyy-MM-dd"));
        Assert.Equal(DateTimeKind.Utc, period.StartUtc!.Value.Kind);
    }

    [Fact]
    public void Invalid_periods_and_dates_are_rejected_instead_of_silently_reinterpreted()
    {
        Assert.Throws<GameAnalyticsQueryException>(() => GameAnalyticsPeriods.Resolve("year", null, Now));
        Assert.Throws<GameAnalyticsQueryException>(() => GameAnalyticsPeriods.Resolve("day", "10/26/2026", Now));
        Assert.Equal("all", GameAnalyticsPeriods.Resolve("alltime", null, Now).Key);
    }
}
