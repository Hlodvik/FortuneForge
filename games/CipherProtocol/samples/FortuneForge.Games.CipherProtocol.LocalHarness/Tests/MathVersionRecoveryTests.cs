using System.Collections.Immutable;
using System.Text.Json;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Games.Slots;
using Microsoft.Extensions.Options;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.LocalHarness.Tests;

public sealed class MathVersionRecoveryTests
{
    private const string Account = LocalTestWallet.AccountId;
    private static readonly CancellationToken Token = CancellationToken.None;
    private static CipherProtocolSpinRequest Request() => new(Guid.NewGuid().ToString("N"), 100);
    private static CipherProtocolRoundService Service(ICipherProtocolRoundStore store, IGameRandomSource random,
        IGameWalletClient wallet, IGameWalletAccountReader accounts, bool enabled = true) =>
        new(store, new CipherProtocolEngine(random), wallet, accounts,
            Options.Create(new CipherProtocolPaidOptions { AllowNewPaidRounds = enabled }), TimeProvider.System);
    private static string Json<T>(T value) => JsonSerializer.Serialize(value, CipherProtocolPaidContract.Json);
    private const string V2MathModelId = "cipher-protocol-math-v2";
    private static CipherProtocolState HistoricalCash(string model = CipherProtocolDefinition.LegacyMathModelId) => new(7, model, null);
    public static IEnumerable<object[]> HistoricalOperationCases() =>
        new[] { CipherProtocolDefinition.LegacyMathModelId, V2MathModelId }.SelectMany(model =>
            new[] { "prepared", "reserved", "outcome_prepared", "settled" }.Select(status => new object[] { model, status }));

    [Theory]
    [MemberData(nameof(HistoricalOperationCases))]
    public async Task ExistingHistoricalCashOperationsRetainTheirModelAndSettleExactlyOnce(string model, string status)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var original = await SeedOperation(store, wallet, HistoricalCash(model), status);
        var originalBefore = Json(original.Before);
        var random = new CountingRandom(failIfUsed: original.Outcome is not null);
        var service = Service(store, random, wallet, wallet, enabled: false);
        var session = await service.ReadStateAsync(Account, Token);
        Assert.Equal(model, session.MathModelId);
        var result = await service.SpinAsync(Account, original.Request, Token);
        Assert.Equal(model, result.MathModelId);
        Assert.Equal(result.MathModelId, result.Outcome.MathModelId);
        Assert.Equal(result.MathModelId, result.State.MathModelId);
        Assert.Equal(8, result.State.Version);
        Assert.Equal(61_440, result.Outcome.WinCents);
        Assert.Equal(161_340, result.BalanceCents);
        Assert.Equal(original.Outcome is null ? 20 : 0, random.Calls);
        Assert.Equal(original.SpinId, result.Outcome.SpinId);
        if (original.Outcome is not null) Assert.Equal(Json(original.Outcome), Json(result.Outcome));
        if (original.Result is not null) Assert.Equal(Json(original.Result), Json(result));
        var stored = await Read(store, original.Request);
        Assert.Equal(originalBefore, Json(stored.Before));
        Assert.Equal(original.AdmissionSha256, stored.AdmissionSha256);
        Assert.Equal(Json(result), Json(await service.SpinAsync(Account, original.Request, Token)));
        Assert.Equal(new long[] { -100, 61_440 }, wallet.JournalEntries.Select(entry => entry.AmountCents));
        Assert.True(CipherProtocolEngine.VerifyReplay(original.Before, result.Outcome));
    }

    [Theory]
    [InlineData(CipherProtocolDefinition.LegacyMathModelId)]
    [InlineData(V2MathModelId)]
    public async Task HistoricalBonusFinishesBeforeTheNextCashAdmissionAtomicallyAdoptsCurrentMath(string model)
    {
        var memory = new InMemoryCipherProtocolRoundStore();
        var before = HistoricalCash(model) with { Bonus = new(1, 8, 100, 0, EmptyGadgets(), []) };
        await SetAccount(memory, before);
        var wallet = new LocalTestWallet();
        var service = Service(memory, new CountingRandom(), wallet, wallet, enabled: false);
        var bonusRequest = Request();
        var legacy = await service.SpinAsync(Account, bonusRequest, Token);
        Assert.True(legacy.Outcome.IsBonusSpin);
        Assert.Null(legacy.State.Bonus);
        Assert.Equal(model, legacy.State.MathModelId);
        Assert.Equal(model, (await service.ReadStateAsync(Account, Token)).MathModelId);
        Assert.DoesNotContain(wallet.JournalEntries, entry => entry.AmountCents < 0);
        Assert.False((await service.ReadStateAsync(Account, Token)).Enabled);
        service = Service(memory, new CountingRandom(), wallet, wallet);

        var request = Request();
        var lostPrepared = new LostStoreReply(memory, "prepared");
        await Assert.ThrowsAsync<IOException>(() => Service(lostPrepared, new CountingRandom(true), wallet, wallet)
            .SpinAsync(Account, request, Token));
        var prepared = await Read(memory, request);
        var view = await memory.ExecuteAsync(Account, request.OperationId,
            value => new CipherProtocolStoreMutation<CipherProtocolStoreView>(value), Token);
        Assert.Equal(CipherProtocolDefinition.MathModelId, prepared.Before.MathModelId);
        Assert.Equal(legacy.State.Version, prepared.Before.Version);
        Assert.Equal(Json(prepared.Before), Json(view.Account.State));
        Assert.Equal(request.OperationId, view.Account.PendingOperationId);
        Assert.Equal(Json(prepared.Before), Json(view.Pending!.Before));
        Assert.Null(prepared.Reservation);
        var result = await service.SpinAsync(Account, request, Token);
        Assert.Equal(CipherProtocolDefinition.MathModelId, result.MathModelId);
        Assert.Equal(legacy.State.Version + 1, result.State.Version);
        Assert.Single(wallet.JournalEntries, entry => entry.AmountCents < 0);
        // Old operation IDs remain immutable even after the account advances to current math.
        Assert.Equal(Json(legacy), Json(await Service(memory, new CountingRandom(true), wallet, wallet, false)
            .SpinAsync(Account, bonusRequest, Token)));
    }

    [Theory]
    [InlineData(CipherProtocolDefinition.LegacyMathModelId, false, 100_000)]
    [InlineData(CipherProtocolDefinition.LegacyMathModelId, true, 0)]
    [InlineData(V2MathModelId, false, 100_000)]
    [InlineData(V2MathModelId, true, 0)]
    public async Task FailedCashAdmissionDoesNotUpgradeIdleHistoricalState(string model, bool enabled, long balance)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var before = HistoricalCash(model);
        await SetAccount(store, before);
        var wallet = new LocalTestWallet(balance);
        var service = Service(store, new CountingRandom(true), wallet, wallet, enabled);
        var request = Request();
        await Assert.ThrowsAsync<CipherProtocolRequestException>(() => service.SpinAsync(Account, request, Token));
        var view = await store.ExecuteAsync(Account, request.OperationId,
            value => new CipherProtocolStoreMutation<CipherProtocolStoreView>(value), Token);
        Assert.Equal(Json(before), Json(view.Account.State));
        Assert.Null(view.Account.PendingOperationId);
        Assert.Null(view.Operation);
        Assert.Empty(wallet.JournalEntries);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("prepared")]
    [InlineData("reserved")]
    public async Task UnsupportedMathCannotMakeAnotherWalletCallOrDraw(string? status)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var before = HistoricalCash() with { MathModelId = "cipher-protocol-math-unsupported" };
        var request = status is null ? Request() : (await SeedOperation(store, wallet, before, status)).Request;
        if (status is null) await SetAccount(store, before);
        var originalEntries = wallet.JournalEntries.ToArray();
        var service = Service(store, new CountingRandom(true), new RejectWallet(), wallet);
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => service.SpinAsync(Account, request, Token));
        Assert.Equal(originalEntries, wallet.JournalEntries);
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => service.ReadStateAsync(Account, Token));
    }

    [Theory]
    [InlineData(CipherProtocolDefinition.LegacyMathModelId, 97_200, 0)]
    [InlineData(V2MathModelId, 129_600, 1)]
    public async Task LaserThenDecoyUsesItsSavedMathAndRecoveryCreditsTheExactAwardOnce(
        string model, long expectedWin, int wildRow)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var gadgets = EmptyGadgets().SetItem(3, new("LASER", 2, false)).SetItem(4, new("DECOY", 2, false));
        var before = new CipherProtocolState(7, model,
            new(8, 8, 100, 0, gadgets, []));
        await SetAccount(store, before);
        var board = new string[][]
        {
            ["WILD", "TEN", "CASH", "CASH"], ["CASH", "RADIO", "CASH", "CASH"],
            ["CASH", "CASH", "CASH", "CASH"], ["INTEL", "CASH", "CASH", "CASH"],
            ["INTEL", "CASH", "CASH", "CASH"]
        };
        // Automated fixture only: settled cells, two stacks, two collection refills,
        // three Laser refills, and one rightward Decoy activation.
        var draws = board.SelectMany(reel => reel).Select(SymbolDraw).Concat([0, 0, 0, 0, 0, 0, 0, 1]);
        var random = new ScriptedRandom(draws);
        var wallet = new LocalTestWallet();
        var request = Request();
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => Service(store, random,
            new LostCompletionReply(wallet), wallet).SpinAsync(Account, request, Token));
        var saved = await Read(store, request);
        Assert.Equal(28, random.Calls);
        Assert.Equal(expectedWin, saved.Outcome!.WinCents);
        Assert.Equal(28, saved.Outcome.Receipt.Draws.Length);
        var result = await Service(store, new CountingRandom(true), wallet, wallet, false)
            .SpinAsync(Account, request, Token);
        Assert.Equal(before.MathModelId, result.MathModelId);
        Assert.Equal(Json(saved.Outcome), Json(result.Outcome));
        Assert.Equal(saved.OutcomeSha256, CipherProtocolPaidContract.Hash(result.Outcome));
        Assert.Equal("WILD", result.Outcome.Board[0][wildRow]);
        Assert.Equal("WILD", result.Outcome.Board[1][wildRow]);
        var copied = result.Outcome.Events.Single(item => item.Type == "wilds-copied");
        Assert.Contains(new CipherProtocolCopyEdge(new(0, wildRow), new(1, wildRow)), copied.CopyEdges);
        Assert.Equal(expectedWin, Assert.Single(result.Outcome.WinningWays).AmountCents);
        Assert.Equal(100_000 + expectedWin, result.BalanceCents);
        Assert.Equal(new[] { expectedWin }, wallet.JournalEntries.Select(entry => entry.AmountCents));
        Assert.True(CipherProtocolEngine.VerifyReplay(before, result.Outcome));
        Assert.Equal(Json(result), Json(await Service(store, new CountingRandom(true), wallet, wallet)
            .SpinAsync(Account, request, Token)));
        Assert.Single(wallet.JournalEntries);
    }

    [Theory]
    [InlineData("prepared")]
    [InlineData("reserved")]
    [InlineData("outcome_prepared")]
    [InlineData("settled")]
    public async Task BookCashRecoveryKeepsItsOriginalSelectionAndCompleteEarnedBonus(string status)
    {
        var scenario = BonusBookScenario.Value;
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var before = new CipherProtocolState(7, CipherProtocolDefinition.BookMathModelId, null);
        var seededRandom = new BookSelectionRandom(scenario.Choice);
        var original = await SeedOperation(store, wallet, before, status, seededRandom);
        await RoundTripPersistedSnapshot(store, original.Request);
        var recoveryRandom = new BookSelectionRandom(scenario.Choice, failIfUsed: original.Outcome is not null);
        var service = Service(store, recoveryRandom, wallet, wallet, enabled: false);

        Assert.True((await service.ReadStateAsync(Account, Token)).Enabled);
        var result = await service.SpinAsync(Account, original.Request, Token);
        Assert.Equal(original.Outcome is null ? 1 : 0, recoveryRandom.Calls);
        Assert.Equal(1, seededRandom.Calls + recoveryRandom.Calls);
        Assert.Equal(CipherProtocolDefinition.BookMathModelId, result.MathModelId);
        Assert.NotNull(result.State.Bonus);
        Assert.Equal(scenario.EntryIndex, result.State.RoundPlan!.EntryIndex);
        Assert.Equal(1, result.State.RoundPlan.NextSpinIndex);
        Assert.Equal(scenario.EntryIndex, result.Outcome.Receipt.Book!.EntryIndex);
        Assert.NotNull(result.Outcome.Receipt.Book.Selection);
        if (original.Outcome is not null) Assert.Equal(Json(original.Outcome), Json(result.Outcome));
        if (original.Result is not null) Assert.Equal(Json(original.Result), Json(result));
        Assert.True(CipherProtocolEngine.VerifyReplay(before, result.Outcome));

        await CompleteBookCycle(store, wallet, result.State, result.Outcome.WinCents, scenario.Entry);
        // Even after the entire cycle advances, the triggering request remains its original cash reply.
        var forbidden = Service(store, new CountingRandom(true), wallet, wallet, enabled: false);
        Assert.Equal(Json(result), Json(await forbidden.SpinAsync(Account, original.Request, Token)));
        Assert.False((await forbidden.ReadStateAsync(Account, Token)).Enabled);
        Assert.Single(wallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    [Theory]
    [InlineData("prepared")]
    [InlineData("reserved")]
    [InlineData("outcome_prepared")]
    [InlineData("settled")]
    public async Task BookBonusRecoveryKeepsItsPersistedPlanWithoutSelectingAnotherRound(string status)
    {
        var scenario = BonusBookScenario.Value;
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        await SetAccount(store, new(0, CipherProtocolDefinition.BookMathModelId, null));
        var cashRandom = new BookSelectionRandom(scenario.Choice);
        var cash = await Service(store, cashRandom, wallet, wallet).SpinAsync(Account, Request(), Token);
        Assert.Equal(1, cashRandom.Calls);
        Assert.NotNull(cash.State.RoundPlan);
        var original = await SeedOperation(store, wallet, cash.State, status, new CountingRandom(true));
        await RoundTripPersistedSnapshot(store, original.Request);
        var service = Service(store, new CountingRandom(true), wallet, wallet, enabled: false);

        var result = await service.SpinAsync(Account, original.Request, Token);
        Assert.True(result.Outcome.IsBonusSpin);
        Assert.Equal(0, original.DebitCents);
        Assert.Equal(scenario.EntryIndex, result.Outcome.Receipt.Book!.EntryIndex);
        Assert.Equal(1, result.Outcome.Receipt.Book.SpinIndex);
        Assert.Null(result.Outcome.Receipt.Book.Selection);
        if (original.Outcome is not null) Assert.Equal(Json(original.Outcome), Json(result.Outcome));
        if (original.Result is not null) Assert.Equal(Json(original.Result), Json(result));
        Assert.True(CipherProtocolEngine.VerifyReplay(cash.State, result.Outcome));
        Assert.Equal(Json(result), Json(await service.SpinAsync(Account, original.Request, Token)));

        await CompleteBookCycle(store, wallet, result.State,
            cash.Outcome.WinCents + result.Outcome.WinCents, scenario.Entry);
        Assert.Equal(Json(cash), Json(await service.SpinAsync(Account,
            new CipherProtocolSpinRequest(cash.OperationId, 100), Token)));
        Assert.Single(wallet.JournalEntries, entry => entry.AmountCents < 0);
    }

    [Fact]
    public async Task LostBookBonusCompletionReplyRecoversTheSameAwardOnceAndPreservesLockedWager()
    {
        var scenario = BonusBookScenario.Value;
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        await SetAccount(store, new(0, CipherProtocolDefinition.BookMathModelId, null));
        var cash = await Service(store, new BookSelectionRandom(scenario.Choice), wallet, wallet)
            .SpinAsync(Account, Request(), Token);
        var request = Request();
        var originalPlan = Json(cash.State.RoundPlan);
        var locked = await Assert.ThrowsAsync<CipherProtocolRequestException>(() =>
            Service(store, new CountingRandom(true), wallet, wallet, enabled: false)
                .SpinAsync(Account, request with { WagerCents = 200 }, Token));
        Assert.Equal("bonus_wager_locked", locked.Code);
        var view = await store.ExecuteAsync(Account, null,
            value => new CipherProtocolStoreMutation<CipherProtocolStoreView>(value), Token);
        Assert.Equal(originalPlan, Json(view.Account.State.RoundPlan));
        Assert.Null(view.Account.PendingOperationId);

        await Assert.ThrowsAsync<GameWalletUnavailableException>(() =>
            Service(store, new CountingRandom(true), new LostCompletionReply(wallet), wallet, enabled: false)
                .SpinAsync(Account, request, Token));
        var saved = await Read(store, request);
        var recovery = Service(store, new CountingRandom(true), wallet, wallet, enabled: false);
        var result = await recovery.SpinAsync(Account, request, Token);
        Assert.Equal(Json(saved.Outcome), Json(result.Outcome));
        Assert.Equal(Json(result), Json(await recovery.SpinAsync(Account, request, Token)));
        Assert.True(CipherProtocolEngine.VerifyReplay(cash.State, result.Outcome));
        await CompleteBookCycle(store, wallet, result.State,
            cash.Outcome.WinCents + result.Outcome.WinCents, scenario.Entry);
    }

    private sealed record BookScenario(int Choice, int EntryIndex, CipherProtocolRoundBook.Entry Entry);
    private static readonly Lazy<BookScenario> BonusBookScenario = new(() =>
    {
        var choice = 0;
        for (var index = 0; index < CipherProtocolRoundBook.Entries.Length; index++)
        {
            var entry = CipherProtocolRoundBook.Entries[index];
            var native = new CipherProtocolEngine(new CipherProtocolBookRandom(entry.Seed))
                .Spin(100, new(0, V2MathModelId, null), Guid.Parse("4cc29e34-d424-408b-87f0-b5cc4ffdd79e"));
            if (native.State.Bonus is not null) return new(choice, index, entry);
            choice = checked(choice + entry.Weight);
        }
        throw new Xunit.Sdk.XunitException("The production book must contain an earned bonus cycle.");
    });

    private static async Task CompleteBookCycle(InMemoryCipherProtocolRoundStore store, LocalTestWallet wallet,
        CipherProtocolState state, long awards, CipherProtocolRoundBook.Entry entry)
    {
        var service = Service(store, new CountingRandom(true), wallet, wallet, enabled: false);
        var spins = 0;
        while (state.Bonus is not null)
        {
            Assert.InRange(++spins, 1, CipherProtocolDefinition.MaximumBonusSpins);
            var request = Request();
            var before = state;
            var result = await service.SpinAsync(Account, request, Token);
            Assert.True(result.Outcome.IsBonusSpin);
            Assert.True(CipherProtocolEngine.VerifyReplay(before, result.Outcome));
            Assert.Equal(Json(result), Json(await service.SpinAsync(Account, request, Token)));
            awards = checked(awards + result.Outcome.WinCents);
            state = result.State;
        }
        Assert.Null(state.RoundPlan);
        Assert.Equal(entry.CycleAwardTenths * 10, awards);
        Assert.Equal(100_000 - 100 + awards, (await wallet.GetStateAsync(Account, Token)).SlotsCreditsBalanceCents);
        Assert.Equal(-100, Assert.Single(wallet.JournalEntries, item => item.AmountCents < 0).AmountCents);
    }

    private static Task<bool> RoundTripPersistedSnapshot(ICipherProtocolRoundStore store, CipherProtocolSpinRequest request) =>
        store.ExecuteAsync(Account, request.OperationId, view => new CipherProtocolStoreMutation<bool>(true,
            JsonSerializer.Deserialize<CipherProtocolAccountData>(Json(view.Account), CipherProtocolPaidContract.Json),
            JsonSerializer.Deserialize<CipherProtocolOperation>(Json(view.Operation), CipherProtocolPaidContract.Json)), Token);

    private static ImmutableArray<CipherProtocolGadgetState> EmptyGadgets() =>
        Enumerable.Range(0, 5).Select(_ => new CipherProtocolGadgetState(null, 0, false)).ToImmutableArray();
    private static int SymbolDraw(string symbol) => CipherProtocolDefinition.SymbolWeights
        .TakeWhile(entry => entry.Symbol != symbol).Sum(entry => entry.Weight);
    private static Task<bool> SetAccount(ICipherProtocolRoundStore store, CipherProtocolState state) =>
        store.ExecuteAsync(Account, null, _ => new CipherProtocolStoreMutation<bool>(true, new(state, null)), Token);
    private static Task<CipherProtocolOperation> Read(ICipherProtocolRoundStore store, CipherProtocolSpinRequest request) =>
        store.ExecuteAsync(Account, request.OperationId,
            value => new CipherProtocolStoreMutation<CipherProtocolOperation>(value.Operation!), Token);

    private static async Task<CipherProtocolOperation> SeedOperation(InMemoryCipherProtocolRoundStore store,
        LocalTestWallet wallet, CipherProtocolState before, string status, IGameRandomSource? random = null)
    {
        var request = Request();
        var id = Guid.NewGuid();
        var preparedAt = DateTimeOffset.UtcNow;
        var debit = before.Bonus is null ? request.WagerCents : 0;
        var admission = CipherProtocolPaidContract.Hash(new
            { accountId = Account, request, spinId = id, preparedAt, before, debit, observation = (object?)null,
                gameId = CipherProtocolPaidContract.GameId });
        var operation = new CipherProtocolOperation(Account, request, CipherProtocolPaidContract.Hash(request),
            id, preparedAt, before, debit, admission, "prepared");
        await Save(operation, new(before, request.OperationId));
        if (status == "prepared") return operation;
        var reserved = await wallet.SettleAsync(Account, new(request.OperationId, admission, debit, 0,
            Phase: GameWalletSettlementPhase.Reserve), Token);
        operation = operation with { Reservation = reserved, Status = "reserved" };
        await Save(operation);
        if (status == "reserved") return operation;
        var outcome = new CipherProtocolEngine(random ?? new CountingRandom()).Spin(request.WagerCents, before, id);
        operation = operation with { Outcome = outcome, OutcomeSha256 = CipherProtocolPaidContract.Hash(outcome), Status = "outcome_prepared" };
        await Save(operation);
        if (status == "outcome_prepared") return operation;
        var settled = await wallet.SettleAsync(Account, new(request.OperationId, operation.OutcomeSha256, 0,
            outcome.WinCents, Phase: GameWalletSettlementPhase.CompleteReservation, ReservationSha256: admission), Token);
        operation = operation with { Status = "settled", Result = new(request.OperationId, CipherProtocolPaidContract.GameId,
            outcome.MathModelId, settled.BalanceAfterCents, outcome, outcome.State, settled) };
        await Save(operation, new(outcome.State, null));
        return operation;

        Task<bool> Save(CipherProtocolOperation saved, CipherProtocolAccountData? account = null) =>
            store.ExecuteAsync(Account, request.OperationId,
                _ => new CipherProtocolStoreMutation<bool>(true, account, saved), Token);
    }

    private sealed class CountingRandom(bool failIfUsed = false) : IGameRandomSource
    {
        public int Calls { get; private set; }
        public int Next(int maximumExclusive)
        {
            if (failIfUsed) throw new Xunit.Sdk.XunitException("Recovery/admission must not draw a new outcome.");
            Calls++;
            return 0;
        }
    }
    private sealed class BookSelectionRandom(int choice, bool failIfUsed = false) : IGameRandomSource
    {
        public int Calls { get; private set; }
        public int Next(int maximumExclusive)
        {
            if (failIfUsed) throw new Xunit.Sdk.XunitException("A saved book round must not be selected again.");
            Calls++;
            Assert.Equal(CipherProtocolRoundBook.TotalWeight, maximumExclusive);
            Assert.InRange(choice, 0, maximumExclusive - 1);
            return choice;
        }
    }
    private sealed class ScriptedRandom(IEnumerable<int> draws) : IGameRandomSource
    {
        private readonly Queue<int> remaining = new(draws);
        public int Calls { get; private set; }
        public int Next(int maximumExclusive)
        {
            Calls++;
            var draw = remaining.Dequeue();
            Assert.InRange(draw, 0, maximumExclusive - 1);
            return draw;
        }
    }
    private sealed class RejectWallet : IGameWalletClient
    {
        public Task<GameWalletSettlementReceipt> SettleAsync(string accountId, GameWalletSettlementRequest request,
            CancellationToken token) => throw new Xunit.Sdk.XunitException("Unsupported math must not reach settlement.");
    }
    private sealed class LostCompletionReply(LocalTestWallet wallet) : IGameWalletClient
    {
        public async Task<GameWalletSettlementReceipt> SettleAsync(string accountId, GameWalletSettlementRequest request, CancellationToken token)
        {
            var receipt = await wallet.SettleAsync(accountId, request, token);
            if (request.Phase == GameWalletSettlementPhase.CompleteReservation) throw new GameWalletUnavailableException();
            return receipt;
        }
    }
    private sealed class LostStoreReply(ICipherProtocolRoundStore store, string status) : ICipherProtocolRoundStore
    {
        public async Task<T> ExecuteAsync<T>(string accountId, string? operationId,
            Func<CipherProtocolStoreView, CipherProtocolStoreMutation<T>> update, CancellationToken token)
        {
            var committed = false;
            var result = await store.ExecuteAsync(accountId, operationId, view =>
            {
                var mutation = update(view);
                committed = mutation.Operation?.Status == status;
                return mutation;
            }, token);
            if (committed) throw new IOException("The committed admission reply was lost.");
            return result;
        }
    }
}
