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
    private static CipherProtocolState LegacyCash() => new(7, CipherProtocolDefinition.LegacyMathModelId, null);

    [Theory]
    [InlineData("prepared")]
    [InlineData("reserved")]
    [InlineData("outcome_prepared")]
    [InlineData("settled")]
    public async Task ExistingLegacyCashOperationsRetainTheirModelAndSettleExactlyOnce(string status)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var wallet = new LocalTestWallet();
        var original = await SeedOperation(store, wallet, LegacyCash(), status);
        var originalBefore = Json(original.Before);
        var random = new CountingRandom(failIfUsed: original.Outcome is not null);
        var service = Service(store, random, wallet, wallet, enabled: false);
        var session = await service.ReadStateAsync(Account, Token);
        Assert.Equal(CipherProtocolDefinition.LegacyMathModelId, session.MathModelId);
        var result = await service.SpinAsync(Account, original.Request, Token);
        Assert.Equal(CipherProtocolDefinition.LegacyMathModelId, result.MathModelId);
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

    [Fact]
    public async Task LegacyBonusFinishesBeforeTheNextCashAdmissionAtomicallyAdoptsCurrentMath()
    {
        var memory = new InMemoryCipherProtocolRoundStore();
        var before = LegacyCash() with { Bonus = new(1, 8, 100, 0, EmptyGadgets(), []) };
        await SetAccount(memory, before);
        var wallet = new LocalTestWallet();
        var service = Service(memory, new CountingRandom(), wallet, wallet, enabled: false);
        var bonusRequest = Request();
        var legacy = await service.SpinAsync(Account, bonusRequest, Token);
        Assert.True(legacy.Outcome.IsBonusSpin);
        Assert.Null(legacy.State.Bonus);
        Assert.Equal(CipherProtocolDefinition.LegacyMathModelId, legacy.State.MathModelId);
        Assert.Equal(CipherProtocolDefinition.LegacyMathModelId, (await service.ReadStateAsync(Account, Token)).MathModelId);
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
    [InlineData(false, 100_000)]
    [InlineData(true, 0)]
    public async Task FailedCashAdmissionDoesNotUpgradeIdleLegacyState(bool enabled, long balance)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var before = LegacyCash();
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
        var before = LegacyCash() with { MathModelId = "cipher-protocol-math-unsupported" };
        var request = status is null ? Request() : (await SeedOperation(store, wallet, before, status)).Request;
        if (status is null) await SetAccount(store, before);
        var originalEntries = wallet.JournalEntries.ToArray();
        var service = Service(store, new CountingRandom(true), new RejectWallet(), wallet);
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => service.SpinAsync(Account, request, Token));
        Assert.Equal(originalEntries, wallet.JournalEntries);
        await Assert.ThrowsAsync<GameWalletUnavailableException>(() => service.ReadStateAsync(Account, Token));
    }

    [Theory]
    [InlineData(false, 97_200, 0)]
    [InlineData(true, 129_600, 1)]
    public async Task LaserThenDecoyUsesItsSavedMathAndRecoveryCreditsTheExactAwardOnce(
        bool current, long expectedWin, int wildRow)
    {
        var store = new InMemoryCipherProtocolRoundStore();
        var gadgets = EmptyGadgets().SetItem(3, new("LASER", 2, false)).SetItem(4, new("DECOY", 2, false));
        var before = new CipherProtocolState(7,
            current ? CipherProtocolDefinition.MathModelId : CipherProtocolDefinition.LegacyMathModelId,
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
        LocalTestWallet wallet, CipherProtocolState before, string status)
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
        var outcome = new CipherProtocolEngine(new CountingRandom()).Spin(request.WagerCents, before, id);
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
