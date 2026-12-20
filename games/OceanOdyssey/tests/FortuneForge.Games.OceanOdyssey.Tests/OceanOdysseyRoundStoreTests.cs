using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.Hosting;
using FortuneForge.Games.OceanOdyssey.Server;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Runtime;
using Google.Api.Gax;
using Google.Cloud.Firestore;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace FortuneForge.Games.OceanOdyssey.Tests;

public sealed class OceanOdysseyRoundStoreTests
{
    private const string Account = "ocean-odyssey-native-player";
    private const string GameId = OceanOdysseyEngine.GameId;

    [OceanOdysseyStoreEmulatorFact]
    public async Task RegisteredPaidEndpointsRequireAnAccountAndBindTheReplyToOneServerSettlement()
    {
        var database = Connect();
        var wallet = new Wallet();
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        builder.Configuration["OceanOdyssey:AllowNewPaidRounds"] = "true";
        builder.Services.AddSingleton(Service(database, wallet, new CryptographicSlotRandom()));
        await using var app = builder.Build();
        app.MapOceanOdysseyPaidRounds(context => context.Request.Headers.ContainsKey("X-Test-Session") ? Account : null);
        await app.StartAsync();
        using var client = new HttpClient { BaseAddress = new Uri(Assert.Single(app.Urls)) };
        const string statePath = OceanOdysseyPaidRouteContract.StatePath;
        const string spinPath = PreparedSlotSpinRoutes.Path;
        var command = new OceanOdysseyPaidSpinCommand(GameId, 100, false, false, PrismfallEngine.EngineVersion);
        using var unavailable = await client.GetAsync(statePath);
        Assert.Equal(HttpStatusCode.Unauthorized, unavailable.StatusCode);
        using var unauthenticated = await client.PostAsJsonAsync(spinPath, command);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthenticated.StatusCode);
        client.DefaultRequestHeaders.Add("X-Test-Session", "local-test");
        var state = await client.GetFromJsonAsync<JsonElement>(statePath);
        Assert.Equal(PrismfallEngine.EngineVersion, state.GetProperty("engineVersion").GetString());
        Assert.Equal(1m, state.GetProperty("pointValueInCents").GetDecimal());
        var current = state.GetProperty("rules");
        Assert.Equal(14, current.GetProperty("lines").GetArrayLength());
        Assert.Equal(Enumerable.Repeat(3, 7).Concat(Enumerable.Repeat(5, 7)),
            current.GetProperty("lineMatchCounts").Deserialize<int[]>());
        var multipliers = current.GetProperty("lineMultipliersTenths").EnumerateArray().ToArray();
        Assert.Equal(14, multipliers.Length);
        Assert.Equal(5, multipliers[0].GetInt32());
        Assert.Equal(50, multipliers[7].GetInt32());
        Assert.All(multipliers, value => Assert.True(value.GetInt32() > 0));
        var percentages = current.GetProperty("symbolPercents").EnumerateObject().ToArray();
        Assert.Equal(7, percentages.Length);
        Assert.All(percentages, pair => Assert.True(pair.Value.GetInt32() > 0 && pair.Value.GetInt32() % 4 == 0));
        Assert.Equal(1m, current.GetProperty("pointValueInCents").GetDecimal());
        Assert.Equal(50, current.GetProperty("minimumWagerPoints").GetInt64());
        Assert.Equal(50_000, current.GetProperty("maximumWagerPoints").GetInt64());
        Assert.Equal(50, current.GetProperty("wagerIncrementPoints").GetInt64());
        var v3 = state.GetProperty("v3Rules");
        Assert.Equal(7, v3.GetProperty("lines").GetArrayLength());
        Assert.Equal(new[] { 3, 3, 3, 3, 5, 5, 5 }, v3.GetProperty("lineMatchCounts").Deserialize<int[]>());
        Assert.Equal(new[] { 20, 30, 50, 100, 450, 750, 1400 }, v3.GetProperty("lineMultipliersTenths").Deserialize<int[]>());
        Assert.Equal(1m, v3.GetProperty("pointValueInCents").GetDecimal());
        var legacy = state.GetProperty("legacyRules");
        Assert.Equal(10, legacy.GetProperty("lines").GetArrayLength());
        Assert.False(legacy.TryGetProperty("lineMatchCounts", out _));
        Assert.False(legacy.TryGetProperty("lineMultipliersTenths", out _));
        Assert.False(legacy.TryGetProperty("symbolPercents", out _));
        Assert.Equal(25m, legacy.GetProperty("pointValueInCents").GetDecimal());
        using var unkeyed = await client.PostAsJsonAsync(spinPath, command);
        Assert.Equal(HttpStatusCode.BadRequest, unkeyed.StatusCode);
        Assert.Equal(0, wallet.Calls);

        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
        foreach (var version in new[] { PrismfallEngine.LegacyEngineVersion, PrismfallEngine.PreviousEngineVersion,
                     PrismfallEngine.SevenLineEngineVersion })
        {
            using var retired = await client.PostAsJsonAsync(spinPath, command with { EngineVersion = version });
            Assert.Equal(HttpStatusCode.Conflict, retired.StatusCode);
        }
        Assert.Equal(0, wallet.Calls);
        using var paid = await client.PostAsJsonAsync(spinPath, command);
        var reply = await paid.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<PrismfallSpinResponse>();
        Assert.NotNull(reply);
        Assert.Equal(GameId, reply.GameId);
        Assert.Equal(PrismfallEngine.EngineVersion, reply.EngineVersion);
        Assert.Equal(1m, reply.PointValueInCents);
        Assert.Equal(100, reply.ChargedWagerCents);
        Assert.Equal(reply.SpinId.ToString("N"), wallet.Last!.OperationId);
        Assert.Equal(reply.Steps.Sum(step => step.AwardPoints), reply.AwardPoints);
        Assert.Equal(reply.AwardPoints, wallet.Last.PayoutCents);
        using var retry = await client.PostAsJsonAsync(spinPath, command);
        Assert.Equal(await paid.Content.ReadAsStringAsync(), await retry.EnsureSuccessStatusCode().Content.ReadAsStringAsync());
        using var changed = await client.PostAsJsonAsync(spinPath, command with { WagerPoints = 150 });
        Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
        Assert.Equal(1, wallet.Calls);
        var saved = Assert.Single((await database.Collection("slotSpinResults").GetSnapshotAsync()).Documents);
        Assert.Equal(Account, saved.GetValue<string>("userId"));
    }

    [OceanOdysseyStoreEmulatorFact]
    public async Task PrismfallSettlesAWagerAndAwardToTheCentWithoutLegacyPointRounding()
    {
        var database = Connect();
        var wallet = new Wallet(initialBalance: 50);
        // Three amethysts on the half-multiplier line pay 50 × 12% × 0.5 = 3 cents.
        var service = Service(database, wallet, new Draws([65_535, 0, 0, 11, 4, 2]));
        var request = new OceanOdysseyRoundRequest("prismfall-cent-precision", 50, false,
            EngineVersion: PrismfallEngine.EngineVersion);
        var result = await service.SpinAsync(Account, request, true, default);
        var reply = PrismfallSpinResponse.From(result);
        Assert.Equal(50, wallet.Last!.WagerCents);
        Assert.Equal(3, wallet.Last.PayoutCents);
        Assert.Equal(3, reply.AwardPoints);
        Assert.Equal(0.03m, reply.SlotsCreditsBalance);
        var win = Assert.Single(Assert.Single(reply.Steps).Wins);
        Assert.Equal(new PrismfallWin(0, "right", "violet", 3, 3), win);
        var after = await service.ReadStateAsync(Account, default);
        Assert.Equal(reply.SlotsCreditsBalance, after.SlotsCreditsBalance);
        var record = Assert.Single((await database.Collection("slotSpinResults").GetSnapshotAsync()).Documents);
        Assert.Equal(0.03d, record.GetValue<double>("wonSlotsCredits"));
        Assert.Equal(-0.47d, record.GetValue<double>("netSlotsCredits"));
    }

    [OceanOdysseyStoreEmulatorFact]
    public async Task ADeclinedPrismfallWagerReturnsNoReelsAndItsRetryCannotSpendFunds()
    {
        var database = Connect();
        var wallet = new Wallet(initialBalance: 99);
        var request = new OceanOdysseyRoundRequest("prismfall-declined-operation", 100, false,
            EngineVersion: PrismfallEngine.EngineVersion);
        var service = Service(database, wallet, new CryptographicSlotRandom());
        var declined = await service.SpinAsync(Account, request, true, default);
        Assert.True(declined.Wallet.InsufficientFunds);
        Assert.Null(declined.Round);
        Assert.Throws<InvalidOperationException>(() => PrismfallSpinResponse.From(declined));
        var state = await service.ReadStateAsync(Account, default);
        Assert.Null(state.PendingOperation);
        Assert.Equal(0.99m, state.SlotsCreditsBalance);
        var retry = await Service(database, wallet, new NoDraws()).SpinAsync(Account, request, true, default);
        Assert.Equal(declined.Wallet, retry.Wallet);
        Assert.Equal(0, wallet.Approvals);
        Assert.Equal(1, wallet.Calls);
        Assert.Empty((await database.Collection("slotSpinResults").GetSnapshotAsync()).Documents);
    }

    [OceanOdysseyStoreEmulatorFact]
    public async Task PrismfallRecoversTheSameStepsAndSettlesOnlyOnceAfterACommittedWalletReplyIsLost()
    {
        var database = Connect();
        var wallet = new Wallet { LoseNextReply = true };
        var operation = new OceanOdysseyRoundRequest("prismfall-committed-debit", 1_000, false,
            EngineVersion: PrismfallEngine.EngineVersion);
        var service = Service(database, wallet, new CryptographicSlotRandom());
        var state = await service.ReadStateAsync(Account, default);
        Assert.Equal(PrismfallEngine.EngineVersion, state.EngineVersion);
        Assert.Equal(PrismfallEngine.WagerPointValueInCents, state.PointValueInCents);
        Assert.Equal(PrismfallEngine.Rules, state.Rules);

        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => service.SpinAsync(Account, operation, true, default));
        var restored = Service(database, wallet, new NoDraws());
        Assert.Equal(operation, (await restored.ReadStateAsync(Account, default)).PendingOperation);
        await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() =>
            restored.SpinAsync(Account, operation with { WagerPoints = 1_050 }, true, default));
        await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() =>
            restored.SpinAsync(Account, operation with { EngineVersion = null }, true, default));
        var conflict = await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() =>
            restored.SpinAsync(Account, operation with { OperationId = "prismfall-second-operation" }, true, default));
        Assert.Equal(operation, conflict.PendingRequest);
        var receipt = await restored.SpinAsync(Account, operation, false, default);
        var response = PrismfallSpinResponse.From(receipt);
        Assert.Equal(1_000, response.ChargedWagerCents);
        Assert.Equal(response.AwardPoints, response.Steps.Sum(step => step.AwardPoints));
        Assert.Equal(response.AwardPoints, wallet.Last!.PayoutCents);
        Assert.Equal((state.SlotsCreditsBalance * 100m - 1_000 + wallet.Last.PayoutCents) / 100m, response.SlotsCreditsBalance);
        Assert.False(wallet.Last.SpendLegacyFreeGame);
        var duplicate = PrismfallSpinResponse.From(await restored.SpinAsync(Account, operation, false, default));
        Assert.Equal(JsonSerializer.Serialize(response), JsonSerializer.Serialize(duplicate));
        Assert.Equal(1, wallet.Approvals);
        Assert.Equal(2, wallet.Calls);
        Assert.Null((await restored.ReadStateAsync(Account, default)).PendingOperation);
        Assert.Single((await database.Collection("slotSpinResults").GetSnapshotAsync()).Documents);
        Assert.Single((await database.Collection(RoundAuditDocuments.Evidence).GetSnapshotAsync()).Documents);
        Assert.Empty((await database.Collection("balanceTransactions").GetSnapshotAsync()).Documents);
    }

    [OceanOdysseyStoreEmulatorFact]
    public async Task PrismfallRejectsAlternateCashRulesAndUnauthorisedFeaturesBeforeDrawingOrDebiting()
    {
        var database = Connect();
        var wallet = new Wallet();
        var service = Service(database, wallet, new NoDraws());
        var request = new OceanOdysseyRoundRequest("prismfall-invalid-request", 500, false,
            EngineVersion: PrismfallEngine.EngineVersion);
        await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() =>
            service.SpinAsync(Account, request with { EngineVersion = null }, true, default));
        await Assert.ThrowsAsync<OceanOdysseyRoundPausedException>(() =>
            service.SpinAsync(Account, request, false, default));
        foreach (var invalid in new[] { request with { EngineVersion = OceanOdysseyEngine.EngineVersion },
                     request with { UseFreeSpin = true }, request with { UseSpecialBoost = true },
                     request with { WagerPoints = 0 }, request with { WagerPoints = 4 },
                     request with { WagerPoints = 51 }, request with { WagerPoints = 50_050 },
                     request with { WagerPoints = long.MaxValue } })
            await Assert.ThrowsAnyAsync<ArgumentException>(() => service.SpinAsync(Account, invalid, true, default));
        Assert.Equal(0, wallet.Calls);
        Assert.Null((await service.ReadStateAsync(Account, default)).PendingOperation);
        Assert.Empty((await database.Collection(OceanOdysseyRoundStore.RawCollectionName).GetSnapshotAsync()).Documents);
    }

    [OceanOdysseyStoreEmulatorFact]
    public async Task PaidScatterAndEnergyRoundRetainsItsExactPayoutWithoutADuplicateDebit()
    {
        var database = Connect();
        var wallet = new Wallet { LoseNextReply = true };
        await SeedNearCollection(database, wagerPoints: 130);
        await SeedBalance(database, "energy", 100);
        var operation = new OceanOdysseyRoundRequest("ocean-odyssey-paid-scatter-001", 10, false);
        var historical = new OceanOdysseyRoundStore(database, ScatterAndLineWinDraws(), TimeProvider.System);
        using var signed = GameSecurityContext.Push(new("ocean-odyssey-request-1", Account, "private-ocean-odyssey-session",
            "203.0.113.19", DateTime.UtcNow, "POST", OceanOdysseyPaidRouteContract.SpinPath, OceanOdysseyPaidRouteContract.AuditGameId,
            null, operation.OperationId, null, null, "sanitized", "direct"));

        // Seed a versionless pre-migration admission. The current service can only recover its saved ID.
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() =>
            historical.SpinAsync(Account, operation, true, wallet, wallet, default));
        var restored = Service(database, wallet, new NoDraws());
        var pending = await restored.ReadStateAsync(Account, default);
        Assert.Equal(operation, pending.PendingOperation);
        Assert.Equal(100, pending.EnergyBalance);
        Assert.Equal(27, pending.SealCollections.Single(track => track.SealId == "rows").Count);
        Assert.Empty((await database.Collection("slotSpinResults").GetSnapshotAsync()).Documents);

        var conflict = await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() => restored.SpinAsync(Account,
            operation with { OperationId = "ocean-odyssey-another-spin", EngineVersion = PrismfallEngine.EngineVersion }, true, default));
        Assert.Equal(operation, conflict.PendingRequest);
        await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() => restored.SpinAsync(Account,
            operation with { WagerPoints = 12 }, true, default));

        var result = await restored.SpinAsync(Account, operation, false, default);
        var round = Assert.IsType<OceanOdysseyPreparedRound>(result.Round);
        Assert.Equal(23, round.Outcome.Audit.EffectiveGame.Paylines.Count);
        Assert.Equal(1.071m, round.Outcome.Audit.EffectiveGame.Math.PayoutMultiplier);
        Assert.Equal(0, round.Outcome.CollectorPoints);
        Assert.DoesNotContain(round.Outcome.Payout.Paylines, line => line.PaylineId == 901);
        Assert.NotEmpty(round.Outcome.Payout.Paylines);
        var multiplied = round.Outcome.Payout.Paylines.SelectMany(line => line.Matches)
            .Sum(match => checked((long)Math.Round(match.AmountPoints * 1.5m, MidpointRounding.AwayFromZero)));
        Assert.Equal(multiplied, round.Progress.SettledPayout.TotalPoints);
        Assert.Equal(1.5m, round.Progress.EnergySettlement.PayoutMultiplier);
        Assert.Equal(100, round.Progress.EnergySettlement.MeterBalanceBeforeReset);
        Assert.Equal(0, result.Features!.EnergyBalance);
        Assert.Empty(round.Outcome.CollectionsAwarded);
        Assert.Equal(6, round.Progress.CollectionFreeSpinsAwarded);
        Assert.Equal(6, round.Outcome.FreeSpinsAwarded);
        Assert.Equal(0, result.Features.SealCollections.Single(track => track.SealId == "rows").Count);
        Assert.Equal(2, result.Features.SealCollections.Single(track => track.SealId == "sync").Count);
        Assert.Equal(12, result.Features.FreeSpinsRemaining);
        Assert.Equal(5, result.Features.FreeSpinWagerPoints);
        Assert.Equal("sync-rand", result.Features.FreeSpinFeatureMode);
        Assert.Equal(250, result.ChargedWagerCents);
        Assert.Equal(round.Progress.SettledPayout.TotalPoints * 25, wallet.Last!.PayoutCents);
        Assert.Equal(round.Outcome.SpinId.ToString("N"), wallet.Last.OperationId);
        Assert.Equal(1, wallet.Approvals);
        Assert.Equal(2, wallet.Calls);
        Assert.Equal(result.Wallet, (await restored.SpinAsync(Account, operation, false, default)).Wallet);
        Assert.Equal(2, wallet.Calls);
        Assert.Single((await database.Collection("slotSpinResults").GetSnapshotAsync()).Documents);
        Assert.Single((await database.Collection(RoundAuditDocuments.Evidence).GetSnapshotAsync()).Documents);
        var raw = Assert.Single((await database.Collection(OceanOdysseyRoundStore.RawCollectionName).GetSnapshotAsync()).Documents);
        Assert.DoesNotContain("private-ocean-odyssey-session", raw.GetValue<string>("preparedJson"), StringComparison.Ordinal);
        Assert.Equal(GameId, (await Guard(database).GetSnapshotAsync()).GetValue<string>(OceanOdysseyRoundStateCodec.OwnerField));
    }

    [OceanOdysseyStoreEmulatorFact]
    public async Task FreeCreditsBlockCashAndSpendLegacyBeforeNewAwardsAtTheSavedOddWager()
    {
        var database = Connect();
        var wallet = new Wallet { LegacyRemaining = 2 };
        var time = new RoundClock();
        await SeedNearCollection(database, wagerPoints: 130, lockedWager: 10);
        await SeedBalance(database, "energy", 100);
        var service = Service(database, wallet, ScatterAndLineWinDraws(), time);
        await Assert.ThrowsAsync<OceanOdysseyFreeSpinsRequiredException>(() => service.SpinAsync(Account,
            new("ocean-odyssey-cash-blocked", 250, false, EngineVersion: PrismfallEngine.EngineVersion), true, default));
        await Assert.ThrowsAsync<OceanOdysseyFreeWagerLockedException>(() => service.SpinAsync(Account,
            new("ocean-odyssey-mismatched-carry", 12, true), true, default));
        Assert.Equal(0, wallet.Calls);

        var first = await service.SpinAsync(Account, new("ocean-odyssey-legacy-award", 10, true), true, default);
        Assert.Equal(13, first.Features!.FreeSpinsRemaining);
        Assert.Equal(5, first.Features.FreeSpinWagerPoints);
        Assert.Equal("sync-rand", first.Features.FreeSpinFeatureMode);
        Assert.Equal(1, wallet.LegacyRemaining);
        Assert.True(wallet.Last!.SpendLegacyFreeGame);
        Assert.Equal(0, first.ChargedWagerCents);

        time.Advance();
        var lastLegacy = await Service(database, wallet, new HighDraws(), time).SpinAsync(Account,
            new("ocean-odyssey-last-legacy", 5, true), true, default);
        Assert.True(wallet.Last!.SpendLegacyFreeGame);
        Assert.Equal(0, wallet.LegacyRemaining);
        Assert.Equal(12, lastLegacy.Features!.FreeSpinsRemaining);
        Assert.Equal(5, lastLegacy.Round!.Outcome.WagerPoints);
        Assert.Equal("sync-rand", lastLegacy.Round.Outcome.Audit.FeatureMode);
        Assert.All(lastLegacy.Round.Outcome.Reels, reel => Assert.Equal(4, reel.Count));

        time.Advance();
        var native = await Service(database, wallet, new HighDraws(), time).SpinAsync(Account,
            new("ocean-odyssey-first-native", 5, true), true, default);
        Assert.False(wallet.Last!.SpendLegacyFreeGame);
        Assert.Equal(0, wallet.Last.ExpectedLegacyFreeGamesRemaining);
        Assert.Equal(11, native.Features!.FreeSpinsRemaining);
        Assert.Equal(0, native.ChargedWagerCents);
    }

    [Theory]
    [InlineData(PrismfallEngine.LegacyEngineVersion)]
    [InlineData(PrismfallEngine.PreviousEngineVersion)]
    [InlineData(PrismfallEngine.SevenLineEngineVersion)]
    public async Task RetiredVersionsReplayFrozenAdmissionsButRejectNewWagersBeforeDrawing(string version)
    {
        var (frozen, _) = await ReadPendingRound(version);
        Assert.Equal(version, frozen.Request.EngineVersion);
        PrismfallRoundPolicy.Validate(frozen);
        Assert.Throws<ArgumentException>(() => PrismfallRoundPolicy.Prepare(Account, frozen.Request, frozen.Before,
            DateTime.UtcNow, null, new NoDraws()));
    }

    [OceanOdysseyStoreEmulatorFact]
    public Task RetiredPrismfallV1RecoversItsOriginalSettlementAndAudit() =>
        CheckHistoricalRecovery(PrismfallEngine.LegacyEngineVersion, expectedSteps: 1, expectedAwardPoints: 4, centsPerPoint: 25);

    [OceanOdysseyStoreEmulatorFact]
    public Task RetiredPrismfallV2RecoversItsOriginalRespinAndAudit() =>
        CheckHistoricalRecovery(PrismfallEngine.PreviousEngineVersion, expectedSteps: 2, expectedAwardPoints: 32, centsPerPoint: 25);

    [OceanOdysseyStoreEmulatorFact]
    public Task RetiredPrismfallV3RecoversItsSevenLineRespinAndCentSettlement() =>
        CheckHistoricalRecovery(PrismfallEngine.SevenLineEngineVersion, expectedSteps: 2, expectedAwardPoints: 568, centsPerPoint: 1);

    private static async Task CheckHistoricalRecovery(string version, int expectedSteps, long expectedAwardPoints, long centsPerPoint)
    {
        var database = Connect();
        var frozen = await SeedPendingRound(database, version);
        var wallet = new Wallet();
        var service = Service(database, wallet, new NoDraws());
        var state = await service.ReadStateAsync(Account, default);
        Assert.Equal(PrismfallEngine.EngineVersion, state.EngineVersion);
        Assert.Equal(frozen.Request, state.PendingOperation);
        Assert.Equal(version, state.PendingOperation!.EngineVersion);
        Assert.Equal(1m, state.PointValueInCents);
        Assert.Equal(25m, state.LegacyRules!.PointValueInCents);
        Assert.Equal(PrismfallEngine.RulesFor(PrismfallEngine.SevenLineEngineVersion), state.V3Rules);
        await Assert.ThrowsAsync<OceanOdysseyRoundConflictException>(() => service.SpinAsync(Account,
            frozen.Request with { EngineVersion = PrismfallEngine.EngineVersion }, true, default));
        Assert.Equal(0, wallet.Calls);

        var result = await service.SpinAsync(Account, frozen.Request, false, default);
        var reply = PrismfallSpinResponse.From(result);
        Assert.Equal(version, reply.EngineVersion);
        Assert.Equal((decimal)centsPerPoint, reply.PointValueInCents);
        Assert.Equal(frozen.Prismfall!.SpinId, reply.SpinId);
        Assert.Equal(frozen.OutcomeSha256, wallet.Last!.OutcomeSha256);
        Assert.Equal(100, wallet.Last.WagerCents);
        Assert.Equal(expectedAwardPoints * centsPerPoint, wallet.Last.PayoutCents);
        Assert.Equal(expectedAwardPoints, reply.AwardPoints);
        Assert.Equal(expectedSteps, reply.Steps.Length);
        Assert.Null((await service.ReadStateAsync(Account, default)).PendingOperation);
        var retry = await Service(database, wallet, new NoDraws()).SpinAsync(Account, frozen.Request, true, default);
        Assert.Equal(JsonSerializer.Serialize(reply), JsonSerializer.Serialize(PrismfallSpinResponse.From(retry)));
        Assert.Equal(1, wallet.Calls);

        var report = PrismfallReport.Capture(result.Round!, result, result.Wallet.SettledAtUtc.UtcDateTime);
        var saved = Assert.Single((await database.Collection(RoundAuditDocuments.Evidence).GetSnapshotAsync()).Documents);
        using var document = JsonDocument.Parse(saved.GetValue<string>("payloadJson"));
        var data = document.RootElement.GetProperty("data");
        Assert.Empty(OceanOdysseySpinEvidence.InspectNative(report.Round.Audit.Summary, data));
        Assert.Equal(version, data.GetProperty("engineAudit").GetProperty("engineVersion").GetString());
    }

    // The original binaries serialized these fixtures. The same first draw starts a respin in v2 and v3.
    private static async Task<(OceanOdysseyPreparedRound Round, string Json)> ReadPendingRound(string version)
    {
        using var reader = new StreamReader(typeof(OceanOdysseyRoundStoreTests).Assembly
            .GetManifestResourceStream($"{version}-pending.json")!);
        var json = (await reader.ReadToEndAsync()).Trim();
        var round = JsonSerializer.Deserialize<OceanOdysseyPreparedRound>(json, RoundAuditCapture.Json)!;
        Assert.Equal(json, JsonSerializer.Serialize(round, RoundAuditCapture.Json));
        return (round, json);
    }

    private static async Task<OceanOdysseyPreparedRound> SeedPendingRound(FirestoreDb database, string version)
    {
        var (round, json) = await ReadPendingRound(version);
        var id = round.AdmissionId.ToString("N");
        var operation = round.Request.OperationId;
        var identity = new Dictionary<string, object>
        {
            ["owner"] = GameId, ["userId"] = Account, ["gameId"] = GameId,
            ["admissionId"] = id, ["operationId"] = operation, ["spinId"] = round.Prismfall!.SpinId.ToString("N")
        };
        var guard = OceanOdysseyRoundStateCodec.Storage.Write(round.Before);
        guard[SlotSpinGuard.ActiveAdmissionField] = id;
        guard[SlotSpinGuard.PreparedAdmissionField] = id;
        var batch = database.StartBatch();
        batch.Create(Guard(database), guard);
        batch.Create(database.Collection(OceanOdysseyRoundStore.RawCollectionName).Document(id),
            new Dictionary<string, object>(identity)
            {
                ["status"] = "pending", ["preparedJson"] = json, ["preparedSha256"] = GameSecurityEventDocuments.Hash(json)
            });
        var index = GameSecurityEventDocuments.Hash($"{GameId}\n{Account}\n{operation}");
        batch.Create(database.Collection("slotPreparedOperations").Document(index), new Dictionary<string, object>(identity)
        {
            ["requestSha256"] = GameSecurityEventDocuments.Hash(JsonSerializer.Serialize(round.Request, RoundAuditCapture.Json))
        });
        await batch.CommitAsync();
        return round;
    }

    private static FirestoreDb Connect() => new FirestoreDbBuilder
    {
        ProjectId = $"ocean-odyssey-native-{Guid.NewGuid():N}"[..29], EmulatorDetection = EmulatorDetection.EmulatorOnly
    }.Build();

    private static OceanOdysseyRoundService Service(FirestoreDb database, Wallet wallet, IGameRandomSource random, TimeProvider? time = null) =>
        new(new OceanOdysseyRoundStore(database, random, time ?? TimeProvider.System), wallet, wallet);

    private static DocumentReference Guard(FirestoreDb database) =>
        database.Collection(SlotSpinGuard.Collection).Document(SlotSpinGuard.DocumentId(Account, GameId));

    private static Task SeedBalance(FirestoreDb database, string name, long value)
    {
        var currency = $"{name}:{GameId}";
        return database.Collection("userBalances").Document($"{Account}_{currency}").CreateAsync(
            new Dictionary<string, object> { ["userId"] = Account, ["currencyId"] = currency, ["available"] = value });
    }

    private static Task SeedNearCollection(FirestoreDb database, long wagerPoints, long? lockedWager = null)
    {
        var fields = new Dictionary<string, object>
        {
            ["sealCounts"] = new Dictionary<string, long> { ["rows"] = 27, ["sync"] = 2 },
            ["sealWagerCents"] = new Dictionary<string, long> { ["rows"] = wagerPoints * 25, ["sync"] = 12 * 25 }
        };
        if (lockedWager is { } wager) fields["freeSpinWagerCents"] = wager * 25;
        return Guard(database).CreateAsync(fields);
    }

    private static Draws ScatterAndLineWinDraws()
    {
        // Three opening 3s, exact trigger scatters, then no bananas or natural seals.
        return new Draws([30, 6, 4, 11, 0, 0, 0, 0, 0, 0, 99]);
    }

    private sealed class Draws(int[] indexes) : IGameRandomSource
    {
        private int cursor;
        public int Next(int maximumExclusive)
        {
            Assert.InRange(cursor, 0, indexes.Length - 1);
            var draw = indexes[cursor++];
            Assert.InRange(draw, 0, maximumExclusive - 1);
            return draw;
        }
    }

    private sealed class HighDraws : IGameRandomSource
    {
        public int Next(int maximumExclusive) => maximumExclusive - 1;
    }

    private sealed class NoDraws : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new InvalidOperationException("A restored spin cannot draw new reels.");
    }

    private sealed class RoundClock : TimeProvider
    {
        private DateTimeOffset now = DateTimeOffset.UtcNow.AddSeconds(-10);
        public override DateTimeOffset GetUtcNow() => now;
        public void Advance() => now = now.AddSeconds(1);
    }

    private sealed class Wallet(long initialBalance = 100_000) : IGameWalletClient, IGameWalletAccountReader
    {
        private readonly Dictionary<string, (GameWalletSettlementRequest Terms, GameWalletSettlementReceipt Receipt)> receipts = [];
        private long balance = initialBalance;
        public long LegacyRemaining { get; set; }
        public int Approvals { get; private set; }
        public int Calls { get; private set; }
        public bool LoseNextReply { get; set; }
        public GameWalletSettlementRequest? Last { get; private set; }

        public Task<GameWalletAccountState> GetStateAsync(string accountId, CancellationToken cancellationToken) =>
            Task.FromResult(new GameWalletAccountState(LegacyRemaining, balance));

        public Task<GameWalletSettlementReceipt> SettleAsync(string accountId, GameWalletSettlementRequest request,
            CancellationToken cancellationToken)
        {
            Last = request;
            Calls++;
            if (receipts.TryGetValue(request.OperationId, out var exact))
            {
                Assert.Equal(exact.Terms, request);
                return Task.FromResult(exact.Receipt with { WasAlreadySettled = true });
            }

            var mismatch = request.ExpectedLegacyFreeGamesRemaining != LegacyRemaining;
            var startingBalance = balance;
            var insufficient = !mismatch && request.WagerCents > startingBalance;
            var approved = !mismatch && !insufficient;
            if (approved)
            {
                balance = startingBalance - request.WagerCents + request.PayoutCents;
                if (request.SpendLegacyFreeGame) LegacyRemaining--;
                Approvals++;
            }
            var receipt = new GameWalletSettlementReceipt(GameWalletSettlementIdentity.CreateId(GameId, accountId, request.OperationId),
                approved && request.WagerCents > 0 ? $"{request.OperationId}-wager" : null,
                approved && request.PayoutCents > 0 ? $"{request.OperationId}-payout" : null,
                startingBalance, approved ? startingBalance - request.WagerCents : startingBalance, balance, DateTimeOffset.UtcNow,
                false, insufficient, false, approved && request.SpendLegacyFreeGame ? $"{request.OperationId}-free-game-use" : null,
                LegacyRemaining, mismatch);
            receipts.Add(request.OperationId, (request, receipt));
            if (LoseNextReply)
            {
                LoseNextReply = false;
                throw new GameWalletUnavailableException();
            }
            return Task.FromResult(receipt);
        }
    }
}

public sealed class OceanOdysseyStoreEmulatorFactAttribute : FactAttribute
{
    public OceanOdysseyStoreEmulatorFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("FIRESTORE_EMULATOR_HOST")))
            Skip = "A Firestore emulator is required for Ocean Odyssey paid round persistence checks.";
    }
}
