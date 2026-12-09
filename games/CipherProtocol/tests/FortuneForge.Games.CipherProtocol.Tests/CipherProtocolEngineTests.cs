using System.Collections.Immutable;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using FortuneForge.Games.CipherProtocol;
using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.Tests;

public sealed class CipherProtocolEngineTests
{
    // These deterministic board fixtures exercise the frozen native core also used by v3 book cycles.
    private static CipherProtocolState NativeInitial => new(0, CipherProtocolDefinition.PreviousMathModelId, null);
    [Fact]
    public void ScatterAwardsCarryTheUnspentChargeAndLockWager()
    {
        var board = Board("TEN");
        board[0][0] = board[1][0] = board[2][0] = "SCATTER";
        board[3][0] = "INTEL";
        var outcome = Spin(board);
        Assert.Equal(8, outcome.State.Bonus!.RemainingSpins);
        Assert.Equal(1, outcome.State.Bonus.Gadgets[3].Charge);
        Assert.Equal(100, outcome.State.Bonus.WagerCents);
        Assert.Throws<ArgumentException>(() => new CipherProtocolEngine(new FixedBoardRandom(Board("TEN")))
            .Spin(200, outcome.State));
        Assert.True(CipherProtocolEngine.VerifyReplay(NativeInitial, outcome));
    }

    [Fact]
    public void BaseChargeDoesNotLeakToTheNextCashSpin()
    {
        var board = Board("TEN");
        board[0][0] = board[0][1] = "INTEL";
        var first = Spin(board);
        var second = Spin(board, first.State);
        Assert.Null(second.State.Bonus);
        Assert.DoesNotContain(second.Events, item => item.Type == "gadget-activated");
        Assert.All(second.BeforeGadgets, gadget => Assert.Equal(new CipherProtocolGadgetState(null, 0, false), gadget));
    }

    [Fact]
    public void FiveWildWaysPayTheirNativeAwardInAdditionToOrdinaryCompletedWays()
    {
        var wins = CipherProtocolWins.Evaluate(Board("WILD"), [1, 1, 1, 1, 1], 100);
        var win = Assert.Single(wins.Where(item => item.Symbol == "WILD"));
        Assert.Equal(1024, win.Ways);
        Assert.Equal(921_600, win.AmountCents);
        Assert.Equal(11, wins.Length);
        Assert.Equal(4_311_040, wins.Sum(item => item.AmountCents));
    }

    [Fact]
    public void MultipleGadgetsResolveInBayOrderAndEmpConvertsItsColumns()
    {
        var board = Board("TEN");
        board[0][0] = board[1][0] = "INTEL";
        var before = Bonus(chargedReel: 0, elite: true);
        before = before with { Bonus = before.Bonus! with
        {
            Gadgets = before.Bonus.Gadgets.SetItem(1, new("DRONE", 2, false))
        } };
        var outcome = Spin(board, before);
        Assert.Equal(new[] { "EMP", "DRONE" }, outcome.Events.Where(item => item.Type == "gadget-activated").Select(item => item.Gadget));
        var emp = outcome.Events.Single(item => item.Type == "wilds-added" && item.Gadget == "EMP");
        Assert.Equal(8, emp.Positions.Length);
        Assert.All(emp.AfterBoard.Take(2).SelectMany(reel => reel), symbol => Assert.Equal("WILD", symbol));
        Assert.Equal(2, outcome.Events.Single(item => item.Type == "wilds-added" && item.Gadget == "DRONE").Positions.Length);
    }

    [Fact]
    public void BonusRetriggersRespectTheLifetimeAwardLimit()
    {
        var board = Board("DEVICE");
        board[0][0] = board[1][0] = board[2][0] = "SCATTER";
        var before = Bonus() with { Bonus = Bonus().Bonus! with { TotalAwardedSpins = 29, RemainingSpins = 2 } };
        var outcome = Spin(board, before);
        Assert.Equal(30, outcome.State.Bonus!.TotalAwardedSpins);
        Assert.Equal(2, outcome.State.Bonus.RemainingSpins);
        var awarded = outcome.Events.Single(item => item.Type == "bonus-retriggered");
        Assert.Equal("+1 protocol spin", awarded.Message);
        Assert.Equal(3, awarded.Positions.Length);
        Assert.Equal(1, awarded.AwardedSpins);
        Assert.Equal(23, outcome.Receipt.Draws.Length);
        Assert.All(outcome.Receipt.Draws.Take(20), draw => Assert.Equal(99, draw.MaximumExclusive));
        Assert.All(outcome.Receipt.Draws.Skip(20), draw => Assert.Equal(90, draw.MaximumExclusive));
        Assert.Equal(388_810, outcome.WinCents);
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            Events = outcome.Events.SetItem(awarded.Sequence, awarded with { AwardedSpins = 3 })
        }));
    }

    [Fact]
    public void ArchivedRetriggerWithoutAwardedSpinsRetainsItsExactJsonAndReplay()
    {
        var board = Board("DEVICE");
        board[0][0] = board[1][0] = board[2][0] = "SCATTER";
        var before = Bonus() with { Bonus = Bonus().Bonus! with { TotalAwardedSpins = 29, RemainingSpins = 2 } };
        var outcome = Spin(board, before);
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var archived = JsonNode.Parse(JsonSerializer.Serialize(outcome, options))!;
        foreach (var item in archived["events"]!.AsArray()) item!.AsObject().Remove("awardedSpins");
        var oldJson = archived.ToJsonString();
        var legacy = JsonSerializer.Deserialize<CipherProtocolSpinOutcome>(oldJson, options)!;
        Assert.Equal(oldJson, JsonSerializer.Serialize(legacy, options));
        Assert.All(legacy.Events, item => Assert.Null(item.AwardedSpins));
        Assert.True(CipherProtocolEngine.VerifyReplay(before, legacy));
    }

    [Fact]
    public void InvalidStateAndWagerAreRejectedBeforeAnyRandomDraw()
    {
        var source = new RejectDrawRandom();
        var engine = new CipherProtocolEngine(source);
        Assert.Throws<ArgumentOutOfRangeException>(() => engine.Spin(101));
        Assert.Throws<ArgumentException>(() => engine.Spin(100, new(0, "unregistered-math", null)));
        var invalid = Bonus() with { Bonus = Bonus().Bonus! with { TotalAwardedSpins = 2, RemainingSpins = 2 } };
        Assert.Throws<ArgumentException>(() => engine.Spin(100, invalid));
    }

    [Fact]
    public void ChipsUpgradeBeforeChargedGadgetsAndDroneTargetsAreDistinct()
    {
        var board = Board("TEN");
        board[1][0] = "CHIP";
        board[1][1] = "INTEL";
        var before = Bonus(chargedReel: 1);
        var outcome = Spin(board, before);
        var upgraded = Assert.Single(outcome.Events.Where(item => item.Type == "chip-upgraded"));
        var fired = Assert.Single(outcome.Events.Where(item => item.Type == "wilds-added"));
        Assert.True(upgraded.Sequence < fired.Sequence);
        Assert.Equal(4, fired.Positions.Length);
        Assert.Equal(4, fired.Positions.Distinct().Count());
        Assert.True(outcome.State.Bonus!.Gadgets[1].Elite);
        Assert.Equal(0, outcome.State.Bonus.Gadgets[1].Charge);
    }

    [Fact]
    public void EliteLaserPermanentlyRemovesTwoTypesAndRefillsWithoutSpecials()
    {
        var board = Board("TEN");
        board[0][0] = "J";
        board[3][0] = "INTEL";
        var before = Bonus(chargedReel: 3, elite: true);
        var outcome = Spin(board, before);
        Assert.Equal(new[] { "TEN", "J" }, outcome.State.Bonus!.BannedSymbols);
        Assert.DoesNotContain(outcome.Board.SelectMany(reel => reel), symbol => symbol is "TEN" or "J");
        var removed = Assert.Single(outcome.Events.Where(item => item.Type == "symbols-removed"));
        Assert.Equal(20, removed.Positions.Length);
        Assert.All(removed.Positions, position => Assert.Contains(
            outcome.Board[position.Reel][position.Row], CipherProtocolDefinition.PayingSymbols));
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
    }

    [Fact]
    public void DecoyCopiesOneGenerationOnlyAndGadgetOrderPrecedesWinEvaluation()
    {
        var board = Board("TEN");
        board[2][0] = "WILD";
        board[4][0] = "INTEL";
        var outcome = Spin(board, Bonus(chargedReel: 4, elite: true));
        Assert.Equal("WILD", outcome.Board[1][0]);
        Assert.Equal("WILD", outcome.Board[3][0]);
        Assert.Equal("TEN", outcome.Board[0][0]);
        Assert.Equal("TEN", outcome.Board[4][0]);
        Assert.True(outcome.Events.Single(item => item.Type == "wilds-copied").Sequence <
            outcome.Events.Single(item => item.Type == "win-evaluated").Sequence);
    }

    [Fact]
    public void HackerChangesWaysRatherThanSymbolIds()
    {
        var board = Board("TEN");
        board[2][0] = "INTEL";
        var outcome = Spin(board, Bonus(chargedReel: 2, elite: true));
        Assert.Equal(3, outcome.ReelMultipliers[2]);
        var win = Assert.Single(outcome.WinningWays);
        Assert.Equal(4L * 4 * 4 * 4 * 4 * 3, win.Ways);
        Assert.Equal("TEN", win.Symbol);
        Assert.Equal(checked((long)(100 * .6m * win.Ways)), win.AmountCents);
    }

    [Fact]
    public void BonusScattersCannotAwardAboveThirtyAndCapEndsUnusedSpins()
    {
        var board = Board("DEVICE");
        board[0][0] = "SCATTER";
        var before = Bonus() with
        {
            Bonus = Bonus().Bonus! with { TotalAwardedSpins = 30, TotalWinCents = 1_499_950 }
        };
        var outcome = Spin(board, before);
        Assert.Equal(50, outcome.WinCents);
        Assert.Equal(50, outcome.WinningWays.Sum(win => win.AmountCents));
        Assert.Null(outcome.State.Bonus);
        Assert.DoesNotContain(outcome.Events, item => item.Type == "bonus-retriggered");
        Assert.Contains(outcome.Events, item => item.Type == "max-win" && item.AmountCents == 1_500_000);
    }

    [Fact]
    public void CashAndBonusPayoutsShareTheAdvertisedMaximumWinBudget()
    {
        var oversized = ImmutableArray.Create(new CipherProtocolWin("DEVICE", 5, 4096, 9m, 3_686_400, []));
        var cashBudget = CipherProtocolWins.AvailableBudget(100, null);
        Assert.Equal(1_500_000, cashBudget);
        Assert.Equal(1_500_000, CipherProtocolWins.Limit(oversized, cashBudget).Sum(win => win.AmountCents));
        var bonus = Bonus().Bonus! with { TotalWinCents = 1_499_950 };
        Assert.Equal(50, CipherProtocolWins.AvailableBudget(100, bonus));
        Assert.Equal(50, CipherProtocolWins.Limit(oversized, CipherProtocolWins.AvailableBudget(100, bonus)).Sum(win => win.AmountCents));
    }

    [Fact]
    public void CashCapCompletesTheRoundInsteadOfAwardingANewBonus()
    {
        var board = Board("WILD");
        board[0][0] = board[1][0] = board[2][0] = "SCATTER";
        var outcome = Spin(board);
        Assert.Equal(1_500_000, outcome.WinCents);
        Assert.Equal(outcome.WinCents, outcome.WinningWays.Sum(win => win.AmountCents));
        Assert.Null(outcome.State.Bonus);
        Assert.Contains(outcome.Events, item => item.Type == "max-win");
        Assert.DoesNotContain(outcome.Events, item => item.Type == "bonus-started");
        Assert.True(CipherProtocolEngine.VerifyReplay(NativeInitial, outcome));
    }

    [Fact]
    public void TriggeringCashWinCountsTowardTheEntirePaidRoundCapWithoutBeingPaidAgain()
    {
        var trigger = Board("WILD");
        trigger[0][0] = trigger[1][0] = trigger[2][0] = "SCATTER";
        trigger[3][0] = "TEN";
        var cash = Spin(trigger);
        Assert.Equal(1_406_040, cash.WinCents);
        Assert.Equal(cash.WinCents, cash.State.Bonus!.TotalWinCents);
        Assert.Equal(8, cash.State.Bonus.RemainingSpins);
        var bonus = Spin(Board("WILD"), cash.State);
        Assert.Equal(93_960, bonus.WinCents);
        Assert.Equal(1_500_000, cash.WinCents + bonus.WinCents);
        Assert.Equal(bonus.WinCents, bonus.WinningWays.Sum(win => win.AmountCents));
        Assert.Null(bonus.State.Bonus);
        Assert.Contains(bonus.Events, item => item.Type == "max-win" && item.AmountCents == 1_500_000);
        Assert.True(CipherProtocolEngine.VerifyReplay(NativeInitial, cash));
        Assert.True(CipherProtocolEngine.VerifyReplay(cash.State, bonus));
    }

    [Fact]
    public void ReceiptAndFinalOutcomeTamperingAreRejected()
    {
        var outcome = Spin(Board("TEN"));
        Assert.False(CipherProtocolEngine.VerifyReplay(NativeInitial, outcome with { WinCents = outcome.WinCents + 1 }));
        var changed = outcome.Receipt.Draws.SetItem(0, outcome.Receipt.Draws[0] with { MaximumExclusive = 1 });
        Assert.False(CipherProtocolEngine.VerifyReplay(NativeInitial, outcome with
        {
            Receipt = outcome.Receipt with { Draws = changed }
        }));
    }

    [Fact]
    public void RandomizedProductionRulesPreserveStateAndEventInvariants()
    {
        var engine = new CipherProtocolEngine(new CryptoTestRandom());
        var state = NativeInitial;
        for (var spin = 0; spin < 1200; spin++)
        {
            var before = state;
            var frozenBefore = JsonSerializer.Serialize(before);
            var outcome = engine.Spin(before.Bonus?.WagerCents ?? 100, before);
            state = outcome.State;
            Assert.Equal(frozenBefore, JsonSerializer.Serialize(before));
            Assert.Equal(before.Version + 1, state.Version);
            Assert.Equal(outcome.WinCents, outcome.WinningWays.Sum(win => win.AmountCents));
            Assert.InRange(outcome.WinCents, 0, 100 * CipherProtocolDefinition.BonusWinCapMultiplier);
            Assert.All(outcome.Board, reel => { Assert.Equal(4, reel.Length); Assert.All(reel, symbol => Assert.Contains(symbol, CipherProtocolDefinition.Symbols)); });
            Assert.Equal(5, outcome.Board.Length);
            Assert.DoesNotContain(outcome.Board.SelectMany(reel => reel), symbol => symbol is "INTEL" or "SCATTER" or "CHIP");
            if (!outcome.IsBonusSpin)
                Assert.DoesNotContain(outcome.Events[0].AfterBoard.SelectMany(reel => reel), symbol => symbol == "CHIP");
            CipherProtocolEngine.ValidateState(state);
            Assert.Equal(Enumerable.Range(0, outcome.Events.Length), outcome.Events.Select(item => item.Sequence));
            for (var index = 1; index < outcome.Events.Length; index++)
                Assert.Equal(JsonSerializer.Serialize(outcome.Events[index - 1].AfterBoard),
                    JsonSerializer.Serialize(outcome.Events[index].BeforeBoard));
            if (spin % 30 == 0) Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
        }
    }

    private static string[][] Board(string symbol) => Enumerable.Range(0, 5)
        .Select(_ => Enumerable.Repeat(symbol, 4).ToArray()).ToArray();

    [Fact]
    public void FirstIntelRevealsRandomGadgetsAndDuplicateKindsAreAllowed()
    {
        var board = Board("TEN");
        board[0][0] = board[1][0] = "INTEL";
        var outcome = Spin(board, Bonus());
        Assert.Equal(2, outcome.Events.Count(item => item.Type == "gadget-revealed"));
        Assert.All(outcome.State.Bonus!.Gadgets.Take(2), gadget =>
        {
            Assert.Equal("EMP", gadget.Kind);
            Assert.Equal(1, gadget.Charge);
        });
        Assert.All(outcome.State.Bonus.Gadgets.Skip(2), gadget => Assert.Null(gadget.Kind));
    }

    [Theory]
    [InlineData(0, 1)]
    [InlineData(70, 2)]
    [InlineData(95, 3)]
    public void SingleCellIntelStacksChargeOneTwoOrThreeSteps(int draw, int amount)
    {
        var board = Board("TEN");
        board[1][0] = "INTEL";
        var outcome = Spin(board, Bonus(), [draw, 1]);
        Assert.Equal(amount, Assert.Single(outcome.Events[0].IntelStacks).Amount);
        var collected = Assert.Single(outcome.Events.Where(item => item.Type == "intel-collected"));
        Assert.Equal(amount, collected.Charge);
        if (amount == 3)
        {
            Assert.Contains(outcome.Events, item => item.Type == "gadget-activated" && item.Gadget == "DRONE");
            Assert.Null(outcome.State.Bonus!.Gadgets[1].Kind);
        }
        else Assert.Equal(amount, outcome.State.Bonus!.Gadgets[1].Charge);
        Assert.True(CipherProtocolEngine.VerifyReplay(Bonus(), outcome));
    }

    [Fact]
    public void FiredBayHidesAndRevealsANewKindOnItsNextIntel()
    {
        var board = Board("TEN");
        board[0][0] = "INTEL";
        var first = Spin(board, Bonus(chargedReel: 0));
        Assert.Null(first.State.Bonus!.Gadgets[0].Kind);
        Assert.Equal(0, first.State.Bonus.Gadgets[0].Charge);
        Assert.Contains(first.Events, item => item.Type == "gadget-hidden" && item.Reel == 0);
        var second = Spin(board, first.State, [0, 4]);
        Assert.Equal("DECOY", second.State.Bonus!.Gadgets[0].Kind);
        Assert.Equal(1, second.State.Bonus.Gadgets[0].Charge);
    }

    [Fact]
    public void CollectionEmitsExactGravityAndPayingRefillBeforeAnyGadget()
    {
        var board = Board("TEN");
        board[0] = ["CASH", "INTEL", "RADIO", "SCATTER"];
        board[1][0] = "CHIP";
        var outcome = Spin(board, Bonus());
        var collection = Assert.Single(outcome.Events.Where(item => item.Type == "specials-collected"));
        Assert.Equal(3, collection.Positions.Length);
        var gravity = Assert.Single(outcome.Events.Where(item => item.Type == "symbols-dropped"));
        Assert.True(collection.Sequence < gravity.Sequence);
        Assert.Equal(new[] { "TEN", "TEN", "CASH", "RADIO" }, gravity.AfterBoard[0]);
        Assert.Contains(new CipherProtocolCellDrop(0, 0, 2, "CASH"), gravity.Drops);
        Assert.Contains(new CipherProtocolCellDrop(0, 2, 3, "RADIO"), gravity.Drops);
        Assert.Equal(3, gravity.RefillPositions.Length);
        Assert.All(gravity.RefillPositions, position => Assert.Contains(
            gravity.AfterBoard[position.Reel][position.Row], CipherProtocolDefinition.PayingSymbols));
        Assert.True(outcome.State.Bonus!.Gadgets[1].Elite);
        Assert.Null(outcome.State.Bonus.Gadgets[1].Kind);
    }

    [Fact]
    public void GadgetTypeOrderOverridesBayPositionAndCollectionPrecedesEffects()
    {
        var board = Board("TEN");
        board[0][0] = board[4][0] = "INTEL";
        var before = Bonus();
        before = before with { Bonus = before.Bonus! with
        {
            Gadgets = before.Bonus.Gadgets.SetItem(0, new("DRONE", 2, false)).SetItem(4, new("EMP", 2, false))
        } };
        var outcome = Spin(board, before);
        var activations = outcome.Events.Where(item => item.Type == "gadget-activated").ToArray();
        Assert.Equal(new[] { "EMP", "DRONE" }, activations.Select(item => item.Gadget));
        Assert.Equal(new int?[] { 4, 0 }, activations.Select(item => item.Reel));
        Assert.True(outcome.Events.Single(item => item.Type == "symbols-dropped").Sequence < activations[0].Sequence);
    }

    [Fact]
    public void LaserCanBanCashAndRadioButCannotBanTheTopThreeSymbols()
    {
        var before = Bonus(chargedReel: 3, elite: true);
        before = before with { Bonus = before.Bonus! with { BannedSymbols = CipherProtocolDefinition.Royals } };
        var board = Board("CASH");
        board[0][0] = "RADIO";
        board[3][0] = "INTEL";
        var outcome = Spin(board, before);
        Assert.Equal(CipherProtocolDefinition.BannableSymbols.ToArray(), outcome.State.Bonus!.BannedSymbols.ToArray());
        Assert.DoesNotContain(outcome.Board.SelectMany(reel => reel), symbol => symbol is "CASH" or "RADIO");
        Assert.All(outcome.Board.SelectMany(reel => reel), symbol => Assert.Contains(symbol, new[] { "GRENADE", "CHARGE", "DEVICE" }));
        var subsequent = Spin(Board("DEVICE"), outcome.State);
        Assert.Equal(CipherProtocolDefinition.BannableSymbols.ToArray(), subsequent.State.Bonus!.BannedSymbols.ToArray());
    }

    [Fact]
    public void BonusRetriggerIsPresentedBeforeChipAndGadgetEffects()
    {
        var board = Board("TEN");
        board[0][0] = "SCATTER";
        board[1][0] = "CHIP";
        board[1][1] = "INTEL";
        var outcome = Spin(board, Bonus(chargedReel: 1));
        var retrigger = outcome.Events.Single(item => item.Type == "bonus-retriggered").Sequence;
        var upgrade = outcome.Events.Single(item => item.Type == "chip-upgraded").Sequence;
        var collection = outcome.Events.Single(item => item.Type == "symbols-dropped").Sequence;
        var gadget = outcome.Events.Single(item => item.Type == "gadget-activated").Sequence;
        var win = outcome.Events.Single(item => item.Type == "win-evaluated").Sequence;
        Assert.True(retrigger < upgrade && upgrade < collection && collection < gadget && gadget < win);
        Assert.Equal(8, outcome.State.Bonus!.RemainingSpins);
    }

    [Fact]
    public void OrdinaryDecoyCanAuthoritativelyCopyRightWithoutRecursion()
    {
        var board = Board("TEN");
        board[2][0] = "WILD";
        board[4][0] = "INTEL";
        var before = Bonus(chargedReel: 4);
        var outcome = Spin(board, before, [0, 0, 1]);
        Assert.Equal("TEN", outcome.Board[1][0]);
        Assert.Equal("WILD", outcome.Board[3][0]);
        Assert.Equal("TEN", outcome.Board[4][0]);
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
    }

    [Fact]
    public void DecoyCopyEdgesDisambiguateAdjacentWildOriginsWithoutChangingDrawsOrPayout()
    {
        var board = Board("TEN");
        board[1][0] = board[3][0] = "WILD";
        board[4][0] = "INTEL";
        var before = Bonus(chargedReel: 4);
        var outcome = Spin(board, before, [0, 0, 1]);
        var copied = outcome.Events.Single(item => item.Type == "wilds-copied");
        Assert.Equal(new[] { new GridPosition(2, 0), new GridPosition(4, 0) }, copied.Positions);
        Assert.Contains(new CipherProtocolCopyEdge(new(1, 0), new(2, 0)), copied.CopyEdges);
        Assert.Contains(new CipherProtocolCopyEdge(new(3, 0), new(4, 0)), copied.CopyEdges);
        Assert.DoesNotContain(new CipherProtocolCopyEdge(new(3, 0), new(2, 0)), copied.CopyEdges);
        Assert.Equal(61_440, outcome.WinCents);
        Assert.Equal(23, outcome.Receipt.Draws.Length);
        Assert.All(outcome.Receipt.Draws.Take(20), draw => Assert.Equal(99, draw.MaximumExclusive));
        Assert.Equal(new[] { 100, 90, 2 }, outcome.Receipt.Draws.Skip(20).Select(draw => draw.MaximumExclusive));
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
        var changed = copied with { CopyEdges = [new(new(3, 0), new(2, 0))] };
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            Events = outcome.Events.SetItem(copied.Sequence, changed)
        }));
    }

    [Fact]
    public void EliteDecoyReportsBothSourcesWhenCopiesMergeIntoOneDestination()
    {
        var board = Board("TEN");
        board[1][0] = board[3][0] = "WILD";
        board[4][0] = "INTEL";
        var before = Bonus(chargedReel: 4, elite: true);
        var outcome = Spin(board, before);
        var copied = outcome.Events.Single(item => item.Type == "wilds-copied");
        Assert.Equal(3, copied.Positions.Length);
        Assert.Equal(4, copied.CopyEdges.Length);
        Assert.Contains(new CipherProtocolCopyEdge(new(1, 0), new(2, 0)), copied.CopyEdges);
        Assert.Contains(new CipherProtocolCopyEdge(new(3, 0), new(2, 0)), copied.CopyEdges);
        Assert.All(copied.CopyEdges, edge =>
        {
            Assert.Equal("WILD", copied.BeforeBoard[edge.From.Reel][edge.From.Row]);
            Assert.Equal("WILD", copied.AfterBoard[edge.To.Reel][edge.To.Row]);
        });
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
    }

    [Fact]
    public void BeforeGadgetsPreserveTheActualBonusEntryChargeWhenIntelOverflowsAndTheBayFires()
    {
        var board = Board("TEN");
        board[1][0] = board[3][0] = "WILD";
        board[4][0] = "INTEL";
        var before = Bonus(chargedReel: 4);
        before = before with { Bonus = before.Bonus! with
        {
            Gadgets = before.Bonus.Gadgets.SetItem(0, new(null, 0, true))
        } };
        var outcome = Spin(board, before, [99, 0, 1]);
        Assert.Equal(before.Bonus.Gadgets.ToArray(), outcome.BeforeGadgets.ToArray());
        Assert.Equal(new CipherProtocolGadgetState("DECOY", 2, false), outcome.BeforeGadgets[4]);
        Assert.Equal(3, Assert.Single(outcome.Events.Single(item => item.Type == "intel-collected").IntelStacks).Amount);
        Assert.Equal(3, outcome.Events.Single(item => item.Type == "intel-collected").Charge);
        Assert.Null(outcome.State.Bonus!.Gadgets[4].Kind);
        Assert.Equal(23, outcome.Receipt.Draws.Length);
        Assert.Equal(61_440, outcome.WinCents);
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            BeforeGadgets = outcome.BeforeGadgets.SetItem(4, new("DECOY", 1, false))
        }));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ArchivedOutcomesWithoutOptionalBeforeGadgetsRetainTheirJsonAndReplay(bool omitCopyEdges)
    {
        var board = Board("TEN");
        board[1][0] = board[3][0] = "WILD";
        board[4][0] = "INTEL";
        var before = Bonus(chargedReel: 4);
        var outcome = Spin(board, before, [0, 0, 1]);
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var archived = JsonNode.Parse(JsonSerializer.Serialize(outcome, options))!;
        archived.AsObject().Remove("beforeGadgets");
        if (omitCopyEdges)
            foreach (var item in archived["events"]!.AsArray()) item!.AsObject().Remove("copyEdges");
        var oldJson = archived.ToJsonString();
        var legacy = JsonSerializer.Deserialize<CipherProtocolSpinOutcome>(oldJson, options)!;
        Assert.Equal(oldJson, JsonSerializer.Serialize(legacy, options));
        Assert.True(legacy.BeforeGadgets.IsDefault);
        if (omitCopyEdges) Assert.All(legacy.Events, item => Assert.True(item.CopyEdges.IsDefault));
        Assert.True(CipherProtocolEngine.VerifyReplay(before, legacy));
    }

    private static CipherProtocolSpinOutcome Spin(string[][] board, CipherProtocolState? before = null, int[]? choices = null) =>
        new CipherProtocolEngine(new FixedBoardRandom(board, before?.Bonus is not null,
            before?.Bonus?.BannedSymbols, choices)).Spin(100, before ?? NativeInitial);

    private static CipherProtocolState Bonus(int chargedReel = -1, bool elite = false) => new(0,
        CipherProtocolDefinition.PreviousMathModelId, new(8, 8, 100, 0,
            CipherProtocolDefinition.Gadgets.Select((kind, reel) => new CipherProtocolGadgetState(reel == chargedReel ? kind : null,
                reel == chargedReel ? 2 : 0, reel == chargedReel && elite)).ToImmutableArray(), []));

    // Scripted sources exist only in this automated test assembly.
    private sealed class FixedBoardRandom(string[][] board, bool allowChips = false,
        ImmutableArray<string>? banned = null, IEnumerable<int>? choices = null) : IGameRandomSource
    {
        private readonly Queue<string> symbols = new(board.SelectMany(reel => reel));
        private readonly Queue<int> decisions = new(choices ?? []);
        public int Next(int maximumExclusive)
        {
            if (symbols.Count == 0) return decisions.Count == 0 ? 0 : decisions.Dequeue();
            var symbol = symbols.Dequeue();
            var index = 0;
            foreach (var item in CipherProtocolDefinition.SymbolWeights.Where(item =>
                (allowChips || item.Symbol != "CHIP") && !(banned?.Contains(item.Symbol) ?? false)))
            {
                if (item.Symbol == symbol) return index;
                index += item.Weight;
            }
            throw new InvalidOperationException("Unknown test symbol.");
        }
    }

    private sealed class CryptoTestRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => RandomNumberGenerator.GetInt32(maximumExclusive);
    }

    private sealed class RejectDrawRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new Xunit.Sdk.XunitException("Validation must precede random draws.");
    }
}
