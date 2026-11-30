using System.Collections.Immutable;
using System.Text.Json;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Games.Slots;
using Microsoft.Extensions.Options;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.LocalHarness.Tests;

public sealed class PaidRoundRecoveryTests
{
    private const string Account = LocalTestWallet.AccountId;
    private static readonly CancellationToken Token = CancellationToken.None;
    private static CipherProtocolSpinRequest Request(long wager = 100) => new(Guid.NewGuid().ToString("N"), wager);
    private static CipherProtocolRoundService Service(ICipherProtocolRoundStore store, IGameRandomSource random,
        IGameWalletClient wallet, IGameWalletAccountReader accounts, bool enabled = true) =>
        new(store, new CipherProtocolEngine(random), wallet, accounts,
            Options.Create(new CipherProtocolPaidOptions { AllowNewPaidRounds = enabled }), TimeProvider.System);

    [Fact]
    public async Task NewPaidRoundsDefaultToDisabledAndDoNotDrawOrDebit()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var random = new CountingRandom();
        var service = Service(store, random, wallet, wallet, enabled: false);
        var error = await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, Request(), Token));
        Assert.Equal("paid_rounds_disabled", error.Code);
        Assert.Equal(0, random.Calls);
        Assert.Empty(wallet.JournalEntries);
        Assert.False((await service.ReadStateAsync(Account, Token)).Enabled);
    }

    [Fact]
    public async Task InsufficientFundsBeforeAdmissionNeverDrawOrChangeState()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet(0);
        var random = new CountingRandom();
        var service = Service(store, random, wallet, wallet);
        var error = await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, Request(), Token));
        Assert.Equal("insufficient_funds", error.Code);
        Assert.Equal(0, random.Calls);
        Assert.Empty(wallet.JournalEntries);
        var state = await service.ReadStateAsync(Account, Token);
        Assert.Equal(0, state.State.Version);
        Assert.Null(state.PendingOperation);
    }

    [Fact]
    public async Task AtomicReserveCanDeclineAfterStaleBalanceWithoutAnyRandomDraw()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet(0);
        var random = new CountingRandom();
        var service = Service(store, random, wallet, new StaleBalanceReader());
        var request = Request();
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var error = await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, request, Token));
            Assert.Equal("insufficient_funds", error.Code);
        }
        Assert.Equal(0, random.Calls);
        Assert.Empty(wallet.JournalEntries);
        var saved = await Read(store, request);
        Assert.Equal("declined", saved!.Status);
        Assert.Null(saved.Outcome);
        Assert.Null((await service.ReadStateAsync(Account, Token)).PendingOperation);
    }

    [Theory]
    [InlineData(GameWalletSettlementPhase.Reserve)]
    [InlineData(GameWalletSettlementPhase.CompleteReservation)]
    public async Task LostWalletReplyRecoversOriginalOperationWithoutAnotherDebit(GameWalletSettlementPhase phase)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var random = new CountingRandom();
        var failure = new LostReplyWallet(wallet, phase);
        var request = Request();
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => Service(store, random, failure, wallet).SpinAsync(Account, request, Token));
        var saved = await Read(store, request);
        Assert.NotNull(saved);
        Assert.Equal(0, (await Service(store, random, wallet, wallet).ReadStateAsync(Account, Token)).State.Version);
        if (phase == GameWalletSettlementPhase.Reserve) Assert.Equal(0, random.Calls);
        else Assert.NotNull(saved!.Outcome);
        var resumedRandom = phase == GameWalletSettlementPhase.Reserve ? random : new CountingRandom(failIfUsed: true);
        var resumed = Service(store, resumedRandom, wallet, wallet);
        var result = await resumed.SpinAsync(Account, request, Token);
        var repeated = await resumed.SpinAsync(Account, request, Token);
        Assert.Equal(JsonSerializer.Serialize(result), JsonSerializer.Serialize(repeated));
        Assert.Equal(saved!.SpinId, result.Outcome.SpinId);
        if (saved.Outcome is not null) Assert.Equal(JsonSerializer.Serialize(saved.Outcome), JsonSerializer.Serialize(result.Outcome));
        Assert.Equal(1, wallet.JournalEntries.Count(entry => entry.AmountCents < 0));
        Assert.Equal(1, result.State.Version);
        Assert.Null((await resumed.ReadStateAsync(Account, Token)).PendingOperation);
        Assert.True(CipherProtocolEngine.VerifyReplay(CipherProtocolState.Initial, result.Outcome));
    }

    [Theory]
    [InlineData("outcome_prepared")]
    [InlineData("settled")]
    public async Task LostStoreReplyRecoversPersistedOutcomeWithoutDrawingAgain(string failAfterStatus)
    {
        var memory = new InMemoryCipherProtocolRoundStore();
        var store = new LostStoreReply(memory, failAfterStatus);
        var wallet = new LocalTestWallet();
        var request = Request();
        await Assert.ThrowsAsync<IOException>(() => Service(store, new CountingRandom(), wallet, wallet).SpinAsync(Account, request, Token));
        var saved = await Read(memory, request);
        Assert.NotNull(saved!.Outcome);
        var recovered = await Service(memory, new CountingRandom(failIfUsed: true), wallet, wallet).SpinAsync(Account, request, Token);
        Assert.Equal(JsonSerializer.Serialize(saved.Outcome), JsonSerializer.Serialize(recovered.Outcome));
        Assert.Equal(1, wallet.JournalEntries.Count(entry => entry.AmountCents < 0));
    }

    [Fact]
    public async Task SettledReplyRecoveryRetainsPreSpinBaysAfterAuthoritativeStateHasAdvanced()
    {
        var memory = new InMemoryCipherProtocolRoundStore();
        var gadgets = Enumerable.Range(0, 5).Select(reel => new CipherProtocolGadgetState(
            reel == 0 ? "DECOY" : null, reel == 0 ? 2 : 0, reel == 1)).ToImmutableArray();
        var before = new CipherProtocolState(5, CipherProtocolDefinition.MathModelId,
            new(8, 8, 100, 0, gadgets, []));
        await memory.ExecuteAsync(Account, null, _ => new CipherProtocolStoreMutation<bool>(true,
            new(before, null)), Token);
        var wallet = new LocalTestWallet();
        var store = new LostStoreReply(memory, "settled");
        // Test-only draws: one Intel cell, a three-paper stack, ordinary refill and Decoy direction.
        var random = new ScriptedRandom(Enumerable.Range(0, 20).Select(index => index == 0 ? 93 : 0).Concat([99, 0, 0]));
        var request = Request();
        await Assert.ThrowsAsync<IOException>(() => Service(store, random, wallet, wallet).SpinAsync(Account, request, Token));
        var resumed = Service(memory, new CountingRandom(failIfUsed: true), wallet, wallet);
        var after = await resumed.ReadStateAsync(Account, Token);
        Assert.Null(after.State.Bonus!.Gadgets[0].Kind);
        var recovered = await resumed.SpinAsync(Account, request, Token);
        Assert.Equal(gadgets.ToArray(), recovered.Outcome.BeforeGadgets.ToArray());
        Assert.Equal(new CipherProtocolGadgetState("DECOY", 2, false), recovered.Outcome.BeforeGadgets[0]);
        Assert.Equal(3, Assert.Single(recovered.Outcome.Events.Single(item => item.Type == "intel-collected").IntelStacks).Amount);
        Assert.Equal(23, recovered.Outcome.Receipt.Draws.Length);
        Assert.True(CipherProtocolEngine.VerifyReplay(before, recovered.Outcome));
        Assert.Equal(JsonSerializer.Serialize(recovered), JsonSerializer.Serialize(await resumed.SpinAsync(Account, request, Token)));
        Assert.DoesNotContain(wallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    [Fact]
    public async Task ReusingOperationForDifferentWagerCannotChangeSettledOutcome()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var random = new CountingRandom();
        var service = Service(store, random, wallet, wallet);
        var request = Request();
        var original = await service.SpinAsync(Account, request, Token);
        var calls = random.Calls;
        var error = await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, request with { WagerCents = 200 }, Token));
        Assert.Equal("operation_conflict", error.Code);
        Assert.Equal(calls, random.Calls);
        Assert.Equal(original.Outcome.SpinId, (await service.SpinAsync(Account, request, Token)).Outcome.SpinId);
    }

    [Fact]
    public async Task PendingRoundRejectsNewOperationAndLocksBonusWager()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var service = Service(store, new CountingRandom(), new LostReplyWallet(wallet, GameWalletSettlementPhase.Reserve), wallet);
        var request = Request();
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => service.SpinAsync(Account, request, Token));
        var conflict = await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, Request(), Token));
        Assert.Equal("round_pending", conflict.Code);
        Assert.Equal(request.OperationId, conflict.PendingOperation!.OperationId);

        var bonusStore = new InMemoryCipherProtocolRoundStore();
        var bonus = new CipherProtocolBonusState(8, 8, 200, 0,
            CipherProtocolDefinition.Gadgets.Select(_ => new CipherProtocolGadgetState(null, 0, false)).ToImmutableArray(), []);
        await bonusStore.ExecuteAsync(Account, null, _ => new CipherProtocolStoreMutation<bool>(true,
            new(new(5, CipherProtocolDefinition.MathModelId, bonus), null)), Token);
        var bonusRandom = new CountingRandom();
        var bonusWallet = new LocalTestWallet();
        var bonusService = Service(bonusStore, bonusRandom, bonusWallet, bonusWallet, enabled: false);
        var locked = await Assert.ThrowsAsync<CipherProtocolRequestException>(() => bonusService.SpinAsync(Account, Request(100), Token));
        Assert.Equal("bonus_wager_locked", locked.Code);
        Assert.Equal(0, bonusRandom.Calls);
        var result = await bonusService.SpinAsync(Account, Request(200), Token);
        Assert.True(result.Outcome.IsBonusSpin);
        Assert.Equal(6, result.State.Version);
        Assert.DoesNotContain(bonusWallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    [Fact]
    public async Task SameOperationIdAcrossAccountsUsesSeparateStateAndSettlement()
    {
        const string other = "cipher-protocol-test-second";
        var wallet = new LocalTestWallet(additionalTestAccounts: new HashSet<string> { other });
        var store = new InMemoryCipherProtocolRoundStore();
        var service = Service(store, new CountingRandom(), wallet, wallet);
        var request = Request();
        var first = await service.SpinAsync(Account, request, Token);
        var second = await service.SpinAsync(other, request, Token);
        Assert.NotEqual(first.Outcome.SpinId, second.Outcome.SpinId);
        Assert.NotEqual(first.Wallet.SettlementId, second.Wallet.SettlementId);
        Assert.Equal(1, (await service.ReadStateAsync(Account, Token)).State.Version);
        Assert.Equal(1, (await service.ReadStateAsync(other, Token)).State.Version);
    }

    [Fact]
    public async Task ConcurrentRetriesPublishOneStateAndOneDebit()
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var service = Service(store, new CountingRandom(), new YieldingWallet(wallet), wallet);
        var request = Request();
        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => service.SpinAsync(Account, request, Token)));
        Assert.Single(results.Select(result => JsonSerializer.Serialize(result)).Distinct());
        Assert.Equal(1, wallet.JournalEntries.Count(entry => entry.AmountCents < 0));
        Assert.Equal(1, (await service.ReadStateAsync(Account, Token)).State.Version);
    }

    private static Task<CipherProtocolOperation?> Read(ICipherProtocolRoundStore store, CipherProtocolSpinRequest request) =>
        store.ExecuteAsync(Account, request.OperationId, view => new CipherProtocolStoreMutation<CipherProtocolOperation?>(view.Operation), Token);

    private sealed class CountingRandom(bool failIfUsed = false) : IGameRandomSource
    {
        public int Calls { get; private set; }
        public int Next(int maximumExclusive)
        {
            if (failIfUsed) throw new InvalidOperationException("Recovery attempted to generate a second outcome.");
            Calls++;
            return 0;
        }
    }
    private sealed class ScriptedRandom(IEnumerable<int> draws) : IGameRandomSource
    {
        private readonly Queue<int> remaining = new(draws);
        public int Next(int maximumExclusive) => remaining.Dequeue();
    }
    private sealed class StaleBalanceReader : IGameWalletAccountReader
    {
        public Task<GameWalletAccountState> GetStateAsync(string accountId, CancellationToken cancellationToken) =>
            Task.FromResult(new GameWalletAccountState(0, 100_000));
    }
    private sealed class LostReplyWallet(LocalTestWallet inner, GameWalletSettlementPhase phase) : IGameWalletClient
    {
        private bool failed;
        public async Task<GameWalletSettlementReceipt> SettleAsync(string accountId, GameWalletSettlementRequest request, CancellationToken token)
        {
            var receipt = await inner.SettleAsync(accountId, request, token);
            if (!failed && request.Phase == phase) { failed = true; throw new GameWalletUnavailableException(); }
            return receipt;
        }
    }
    private sealed class YieldingWallet(LocalTestWallet inner) : IGameWalletClient
    {
        public async Task<GameWalletSettlementReceipt> SettleAsync(string accountId, GameWalletSettlementRequest request, CancellationToken token)
        {
            await Task.Delay(5, token);
            return await inner.SettleAsync(accountId, request, token);
        }
    }
    private sealed class LostStoreReply(ICipherProtocolRoundStore inner, string status) : ICipherProtocolRoundStore
    {
        private bool failed;
        public async Task<T> ExecuteAsync<T>(string accountId, string? operationId,
            Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update, CancellationToken token)
        {
            var shouldFail = false;
            var result = await inner.ExecuteAsync(accountId, operationId, view =>
            {
                var mutation = update(view);
                shouldFail = mutation.Operation?.Status == status;
                return mutation;
            }, token);
            if (!failed && shouldFail) { failed = true; throw new IOException("A committed store reply was lost."); }
            return result;
        }
    }
}
