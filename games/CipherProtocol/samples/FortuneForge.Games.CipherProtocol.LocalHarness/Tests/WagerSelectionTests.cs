using System.Collections.Immutable;
using System.Text.Json;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Games.Slots;
using Microsoft.Extensions.Options;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.LocalHarness.Tests;

public sealed class WagerSelectionTests
{
    private const string Account = LocalTestWallet.AccountId;
    private static readonly CancellationToken Token = CancellationToken.None;
    private static CipherProtocolSpinRequest Request(long wager) => new(Guid.NewGuid().ToString("N"), wager);
    private static CipherProtocolRoundService Service(ICipherProtocolRoundStore store, IGameWalletClient wallet,
        IGameWalletAccountReader accounts, bool enabled = true, IGameRandomSource? random = null) =>
        new(store, new CipherProtocolEngine(random ?? new ZeroRandom()), wallet, accounts,
            Options.Create(new CipherProtocolPaidOptions { AllowNewPaidRounds = enabled }), TimeProvider.System);
    private static string Json<T>(T value) => JsonSerializer.Serialize(value, CipherProtocolPaidContract.Json);

    [Fact]
    public async Task NewAccountStartsAtFiveRandWithoutDrawingDebitingOrRecordingAPlayedWager()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var service = Service(store, wallet, wallet, enabled: false, random: new ForbiddenRandom());
        var reply = await service.ReadStateAsync(Account, Token);
        Assert.Equal(500, reply.SelectedWagerCents);
        Assert.False(reply.Enabled);
        Assert.Equal(0, reply.State.Version);
        Assert.Null((await View(store)).Account.LastWagerCents);
        Assert.Empty(wallet.JournalEntries);
    }

    [Fact]
    public async Task LastActuallySettledWagerSurvivesNewServicesAndRepeatedStateReads()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var played = await Service(store, wallet, wallet).SpinAsync(Account, Request(1_000), Token);
        var original = (await View(store)).Account;
        Assert.Equal(1_000, original.LastWagerCents);
        for (var read = 0; read < 3; read++)
            Assert.Equal(1_000, (await Service(store, wallet, wallet, random: new ForbiddenRandom()).ReadStateAsync(Account, Token)).SelectedWagerCents);
        Assert.Equal(Json(original), Json((await View(store)).Account));
        Assert.Equal(new[] { -1_000L, played.Outcome.WinCents }.Where(amount => amount != 0),
            wallet.JournalEntries.Select(entry => entry.AmountCents));
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task RejectedOrDeclinedRequestsCannotReplaceTheLastPlayedWager(bool enabled, bool staleBalance)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        await SetAccount(store, new(CipherProtocolState.Initial, null, 1_000));
        var wallet = new LocalTestWallet(0);
        var service = Service(store, wallet, staleBalance ? new StaleBalance() : wallet,
            enabled, new ForbiddenRandom());
        await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, Request(2_000), Token));
        var view = await View(store);
        Assert.Equal(1_000, view.Account.LastWagerCents);
        Assert.Null(view.Account.PendingOperationId);
        Assert.Equal(1_000, (await service.ReadStateAsync(Account, Token)).SelectedWagerCents);
        Assert.Empty(wallet.JournalEntries);
    }

    [Fact]
    public async Task PendingWagerTakesPrecedenceWithoutBecomingLastPlayedUntilSettlement()
    {
        var memory = new InMemoryCipherProtocolRoundStore();
        await SetAccount(memory, new(CipherProtocolState.Initial, null, 1_000));
        var wallet = new LocalTestWallet();
        var request = Request(2_000);
        await Assert.ThrowsAsync<IOException>(() => Service(new LostPreparedReply(memory), wallet, wallet,
            random: new ForbiddenRandom()).SpinAsync(Account, request, Token));
        var service = Service(memory, wallet, wallet);
        Assert.Equal(2_000, (await service.ReadStateAsync(Account, Token)).SelectedWagerCents);
        Assert.Equal(1_000, (await View(memory)).Account.LastWagerCents);
        Assert.Empty(wallet.JournalEntries);
        await service.SpinAsync(Account, request, Token);
        Assert.Equal(2_000, (await View(memory)).Account.LastWagerCents);
    }

    [Fact]
    public async Task BonusLockedWagerTakesPrecedenceOverPreviousCashSelection()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var bonus = new CipherProtocolBonusState(8, 8, 2_000, 0,
            Enumerable.Range(0, 5).Select(_ => new CipherProtocolGadgetState(null, 0, false)).ToImmutableArray(), []);
        await SetAccount(store, new(new(3, CipherProtocolDefinition.LegacyMathModelId, bonus), null, 1_000));
        var wallet = new LocalTestWallet();
        var reply = await Service(store, wallet, wallet, enabled: false, random: new ForbiddenRandom()).ReadStateAsync(Account, Token);
        Assert.Equal(2_000, reply.SelectedWagerCents);
        Assert.Equal(1_000, (await View(store)).Account.LastWagerCents);
        Assert.Equal(CipherProtocolDefinition.LegacyMathModelId, reply.MathModelId);
    }

    [Fact]
    public async Task LegacyAccountRecoversTheLatestAuthenticatedSettledWagerWithinItsStateCheckpoint()
    {
        const string other = "cipher-protocol-test-wager-other";
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet(additionalTestAccounts: new HashSet<string> { other });
        var service = Service(store, wallet, wallet);
        await service.SpinAsync(Account, Request(200), Token);
        var last = Request(1_000);
        var played = await service.SpinAsync(Account, last, Token);
        var archive = (await View(store, last.OperationId)).Operation!;
        var archiveJson = Json(archive);
        // A journal entry beyond the restored account checkpoint is not evidence of its last wager.
        await service.SpinAsync(Account, Request(2_000), Token);
        await service.SpinAsync(other, Request(5_000), Token);
        await SetAccount(store, new(played.State, null));
        var legacyJson = Json(new CipherProtocolAccountData(played.State, null));
        Assert.DoesNotContain("lastWagerCents", legacyJson);
        var selected = await service.ReadStateAsync(Account, Token);
        Assert.Equal(1_000, selected.SelectedWagerCents);
        Assert.Equal(1_000, (await View(store)).Account.LastWagerCents);
        Assert.Equal(played.State.Version, selected.State.Version);
        Assert.Equal(archiveJson, Json((await View(store, last.OperationId)).Operation));
        Assert.Equal(Json(played), Json(await service.SpinAsync(Account, last, Token)));
    }

    [Fact]
    public async Task HistoricalInferenceRejectsWrongAccountDeclinesAndInvalidHashesOrAmounts()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var request = Request(1_000);
        var result = await Service(store, wallet, wallet).SpinAsync(Account, request, Token);
        var settled = (await View(store, request.OperationId)).Operation!;
        var account = new CipherProtocolAccountData(result.State, null);
        var invalid = new[]
        {
            settled with { AccountId = "another-account" },
            settled with { Status = "declined" },
            settled with { Status = "prepared", Result = null, Outcome = null },
            settled with { RequestSha256 = "wrong" },
            settled with { OutcomeSha256 = "wrong" },
            settled with { Request = request with { WagerCents = 123 } },
            settled with { Result = result with { OperationId = Guid.NewGuid().ToString("N") } },
            settled with { Result = result with { Wallet = result.Wallet with { InsufficientFunds = true } } }
        };
        Assert.Null(CipherProtocolWagerHistory.RecoverLastWager(Account, account, invalid));
        Assert.Equal(1_000, CipherProtocolWagerHistory.RecoverLastWager(Account, account, invalid.Append(settled)));
    }

    [Fact]
    public void MissingOptionalLastWagerKeepsLegacyAccountJsonAndDigestUnchanged()
    {
        var json = Json(new { state = CipherProtocolState.Initial, pendingOperationId = (string?)null });
        var archived = JsonSerializer.Deserialize<CipherProtocolAccountData>(json, CipherProtocolPaidContract.Json)!;
        Assert.Null(archived.LastWagerCents);
        Assert.Equal(json, Json(archived));
        Assert.Equal(CipherProtocolPaidContract.HashText(json), CipherProtocolPaidContract.Hash(archived));
    }

    private static Task<CipherProtocolStoreView> View(InMemoryCipherProtocolRoundStore store, string? operation = null) =>
        store.ExecuteAsync(Account, operation, value => new CipherProtocolStoreMutation<CipherProtocolStoreView>(value), Token);
    private static Task<bool> SetAccount(InMemoryCipherProtocolRoundStore store, CipherProtocolAccountData account) =>
        store.ExecuteAsync(Account, null, _ => new CipherProtocolStoreMutation<bool>(true, account), Token);
    private sealed class ZeroRandom : IGameRandomSource { public int Next(int maximumExclusive) => 0; }
    private sealed class ForbiddenRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new Xunit.Sdk.XunitException("Reading/selecting/rejecting a wager must not generate an outcome.");
    }
    private sealed class StaleBalance : IGameWalletAccountReader
    {
        public Task<GameWalletAccountState> GetStateAsync(string accountId, CancellationToken token) =>
            Task.FromResult(new GameWalletAccountState(0, 100_000));
    }
    private sealed class LostPreparedReply(ICipherProtocolRoundStore store) : ICipherProtocolRoundStore
    {
        public async Task<T> ExecuteAsync<T>(string accountId, string? operationId,
            Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update, CancellationToken token)
        {
            var prepared = false;
            var result = await store.ExecuteAsync(accountId, operationId, view =>
            {
                var mutation = update(view);
                prepared = mutation.Operation?.Status == "prepared";
                return mutation;
            }, token);
            if (prepared) throw new IOException("The prepared operation reply was lost.");
            return result;
        }
    }
}
