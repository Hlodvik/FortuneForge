using System.Collections.Immutable;
using System.Text.Json;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

/// <summary>Authoritative original game logic. The caller owns admission, persistence and settlement.</summary>
public sealed class CipherProtocolEngine(IGameRandomSource random)
{
    public CipherProtocolSpinOutcome Spin(long wagerCents, CipherProtocolState? state = null, Guid? spinId = null)
    {
        ArgumentNullException.ThrowIfNull(random);
        state ??= CipherProtocolState.Initial;
        ValidateState(state);
        CipherProtocolDefinition.ValidateWager(wagerCents);
        if (state.Bonus is { } locked && locked.WagerCents != wagerCents)
            throw new ArgumentException("The bonus wager is locked.", nameof(wagerCents));
        var id = spinId ?? Guid.NewGuid();
        if (id == Guid.Empty) throw new ArgumentException("A spin identifier is required.", nameof(spinId));
        if (state.MathModelId == CipherProtocolDefinition.BookMathModelId)
            return CipherProtocolRoundBookEngine.Spin(random, wagerCents, state, id);

        var draw = new RecordedRandom(random);
        var bonus = state.Bonus;
        var banned = bonus?.BannedSymbols.ToList() ?? [];
        var board = Enumerable.Range(0, CipherProtocolDefinition.ReelCount).Select(_ => Enumerable.Range(0, CipherProtocolDefinition.RowCount)
            .Select(_ => CipherProtocolDefinition.DrawSymbol(draw.Next, banned, allowChips: bonus is not null)).ToArray()).ToArray();
        var work = new CipherProtocolSpinWork(board, draw.Next,
            bonus?.Gadgets.ToArray() ?? Enumerable.Range(0, CipherProtocolDefinition.ReelCount)
                .Select(_ => new CipherProtocolGadgetState(null, 0, false)).ToArray(), banned, state.MathModelId);
        var beforeGadgets = work.Gadgets.ToImmutableArray();
        var intelStacks = work.Positions("INTEL").Select(position => new CipherProtocolIntelStack(
            position.Reel, position.Row, CipherProtocolDefinition.DrawIntelAmount(draw.Next))).ToArray();
        work.Emit("reels-settled", work.Snapshot(), [], message: "Reels settled", intelStacks: intelStacks);

        // Special entitlements are latched from the settled board before any gadget can overwrite cells.
        var scatters = work.Positions("SCATTER");
        var extra = bonus is null ? 0 : Math.Min(scatters.Length,
            CipherProtocolDefinition.MaximumBonusSpins - bonus.TotalAwardedSpins);
        var remaining = bonus is null ? 0 : bonus.RemainingSpins - 1 + extra;
        var totalAwarded = (bonus?.TotalAwardedSpins ?? 0) + extra;
        if (extra > 0)
            work.Emit("bonus-retriggered", work.Snapshot(), scatters, remainingSpins: remaining,
                message: $"+{extra} protocol spin{(extra == 1 ? "" : "s")}", awardedSpins: extra);
        if (bonus is not null)
        {
            foreach (var reel in work.Positions("CHIP").Select(position => position.Reel).Distinct())
            {
                if (work.Gadgets[reel].Elite) continue;
                work.Gadgets[reel] = work.Gadgets[reel] with { Elite = true };
                work.Emit("chip-upgraded", work.Snapshot(), work.Positions("CHIP").Where(p => p.Reel == reel),
                    reel, work.Gadgets[reel].Kind, elite: true, message: "Gadget upgraded for the rest of this bonus");
            }
        }
        foreach (var reel in Enumerable.Range(0, CipherProtocolDefinition.ReelCount))
        {
            var stacks = intelStacks.Where(stack => stack.Reel == reel).ToArray();
            var intel = stacks.Select(stack => new GridPosition(stack.Reel, stack.Row)).ToArray();
            if (intel.Length == 0) continue;
            var gadget = work.Gadgets[reel];
            if (gadget.Kind is null)
            {
                gadget = gadget with { Kind = CipherProtocolDefinition.Gadgets[draw.Next(CipherProtocolDefinition.Gadgets.Length)] };
                work.Gadgets[reel] = gadget;
                work.Emit("gadget-revealed", work.Snapshot(), intel, reel, gadget.Kind, 0, gadget.Elite,
                    message: $"{gadget.Kind} revealed");
            }
            var charge = Math.Min(CipherProtocolDefinition.MaximumGadgetCharge, gadget.Charge + stacks.Sum(stack => stack.Amount));
            work.Gadgets[reel] = gadget with { Charge = charge };
            work.Emit("intel-collected", work.Snapshot(), intel, reel, gadget.Kind, charge, gadget.Elite,
                message: $"{gadget.Kind} charged {charge}/{CipherProtocolDefinition.MaximumGadgetCharge}", intelStacks: stacks);
        }
        CipherProtocolCollection.CollectAndRefill(work);
        var activations = CipherProtocolDefinition.Gadgets.SelectMany(kind => Enumerable.Range(0, CipherProtocolDefinition.ReelCount)
            .Where(reel => work.Gadgets[reel].Kind == kind && work.Gadgets[reel].Charge == CipherProtocolDefinition.MaximumGadgetCharge)).ToArray();
        foreach (var reel in activations)
        {
            var gadget = work.Gadgets[reel];
            work.Emit("gadget-activated", work.Snapshot(), [], reel, gadget.Kind, CipherProtocolDefinition.MaximumGadgetCharge, gadget.Elite,
                message: $"{(gadget.Elite ? "Elite " : "")}{gadget.Kind} activated");
            CipherProtocolGadgets.Activate(work, reel, bonus is not null);
            work.Gadgets[reel] = new(null, 0, gadget.Elite);
            work.Emit("gadget-hidden", work.Snapshot(), [], reel, charge: 0, elite: gadget.Elite,
                message: "Gadget bay hidden until the next Intel reveal");
        }

        var rawWins = CipherProtocolWins.Evaluate(work.Board, work.Multipliers, wagerCents);
        var rawWin = rawWins.Sum(win => win.AmountCents);
        var cap = checked(wagerCents * CipherProtocolDefinition.BonusWinCapMultiplier);
        var available = CipherProtocolWins.AvailableBudget(wagerCents, bonus);
        var wins = CipherProtocolWins.Limit(rawWins, available);
        var win = wins.Sum(line => line.AmountCents);
        work.Emit("win-evaluated", work.Snapshot(), wins.SelectMany(line => line.Positions).Distinct(),
            amountCents: win, message: "All gadget effects complete; final ways evaluated");

        CipherProtocolBonusState? nextBonus = null;
        if (bonus is null)
        {
            var award = CipherProtocolDefinition.InitialBonusSpins(scatters.Length);
            if (win == cap)
                work.Emit("max-win", work.Snapshot(), [], amountCents: win, remainingSpins: 0,
                    message: "Protocol win cap reached; cash round complete");
            else if (award > 0)
            {
                nextBonus = new(award, award, wagerCents, win, work.Gadgets.ToImmutableArray(), []);
                work.Emit("bonus-started", work.Snapshot(), scatters, remainingSpins: award,
                    message: $"{award} protocol spins awarded");
            }
        }
        else
        {
            var totalWin = checked(bonus.TotalWinCents + win);
            if (totalWin >= cap)
            {
                work.Emit("max-win", work.Snapshot(), [], amountCents: totalWin, remainingSpins: 0,
                    message: "Protocol win cap reached");
                remaining = 0;
            }
            if (remaining == 0)
                work.Emit("bonus-ended", work.Snapshot(), [], amountCents: totalWin, remainingSpins: 0,
                    message: "Protocol complete");
            else
                nextBonus = new(remaining, totalAwarded, wagerCents, totalWin,
                    work.Gadgets.ToImmutableArray(), work.Banned.ToImmutableArray());
        }
        return new(id, CipherProtocolDefinition.GameId, state.MathModelId,
            wagerCents, bonus is not null, work.Snapshot(), work.Multipliers.ToImmutableArray(), win, wins,
            work.Events.ToImmutableArray(), new(checked(state.Version + 1), state.MathModelId, nextBonus),
            new(state.MathModelId, state.Version, draw.Draws.ToImmutableArray()))
        {
            BeforeGadgets = beforeGadgets
        };
    }

    public static void ValidateState(CipherProtocolState state)
    {
        ArgumentNullException.ThrowIfNull(state);
        if (state.Version is < 0 or int.MaxValue || !CipherProtocolDefinition.IsSupportedMathModel(state.MathModelId))
            throw new ArgumentException("The saved Nightwire state version is unsupported.", nameof(state));
        if (state.MathModelId != CipherProtocolDefinition.BookMathModelId && state.RoundPlan is not null)
            throw new ArgumentException("Historical Nightwire math cannot contain a round-book plan.", nameof(state));
        if (state.Bonus is not { } bonus)
        {
            if (state.MathModelId == CipherProtocolDefinition.BookMathModelId)
                CipherProtocolRoundBookEngine.ValidateState(state);
            return;
        }
        CipherProtocolDefinition.ValidateWager(bonus.WagerCents);
        if (bonus.RemainingSpins <= 0 || bonus.TotalAwardedSpins < 8 || bonus.TotalAwardedSpins < bonus.RemainingSpins ||
            bonus.TotalAwardedSpins > CipherProtocolDefinition.MaximumBonusSpins || bonus.TotalWinCents < 0 ||
            bonus.TotalWinCents >= checked(bonus.WagerCents * CipherProtocolDefinition.BonusWinCapMultiplier) ||
            bonus.Gadgets.IsDefault || bonus.Gadgets.Length != CipherProtocolDefinition.ReelCount || bonus.BannedSymbols.IsDefault ||
            bonus.BannedSymbols.Distinct().Count() != bonus.BannedSymbols.Length ||
            bonus.BannedSymbols.Any(symbol => !CipherProtocolDefinition.BannableSymbols.Contains(symbol)))
            throw new ArgumentException("The saved Nightwire bonus is invalid.", nameof(state));
        for (var reel = 0; reel < CipherProtocolDefinition.ReelCount; reel++)
            if (bonus.Gadgets[reel] is not { } gadget ||
                gadget.Charge < 0 || gadget.Charge >= CipherProtocolDefinition.MaximumGadgetCharge ||
                (gadget.Charge == 0 ? gadget.Kind is not null : gadget.Kind is null || !CipherProtocolDefinition.Gadgets.Contains(gadget.Kind)))
                throw new ArgumentException("The saved Nightwire gadget is invalid.", nameof(state));
        if (state.MathModelId == CipherProtocolDefinition.BookMathModelId)
            CipherProtocolRoundBookEngine.ValidateState(state);
    }

    public static bool VerifyReplay(CipherProtocolState before, CipherProtocolSpinOutcome outcome)
    {
        try
        {
            if (before is null || outcome is null || outcome.Receipt is null || outcome.State is null) return false;
            if (!CipherProtocolDefinition.IsSupportedMathModel(before.MathModelId) ||
                outcome.MathModelId != before.MathModelId || outcome.Receipt.MathModelId != before.MathModelId ||
                outcome.Receipt.PriorStateVersion != before.Version) return false;
            if (before.MathModelId == CipherProtocolDefinition.BookMathModelId)
            {
                if (outcome.Receipt.Book is not { } book || book.BookId != CipherProtocolRoundBook.BookId)
                    return false;
                var selections = book.Selection is { } selection ? ImmutableArray.Create(selection) : [];
                var bookReplay = new ReplayRandom(selections);
                var bookActual = new CipherProtocolEngine(bookReplay).Spin(outcome.WagerCents, before, outcome.SpinId);
                return bookReplay.Exhausted && JsonSerializer.Serialize(bookActual) == JsonSerializer.Serialize(outcome);
            }
            if (outcome.Receipt.Book is not null) return false;
            var replay = new ReplayRandom(outcome.Receipt.Draws);
            var actual = new CipherProtocolEngine(replay).Spin(outcome.WagerCents, before, outcome.SpinId);
            if (outcome.Events.IsDefault || actual.Events.Length != outcome.Events.Length || outcome.Events.Any(item => item is null))
                return false;
            // Older archives omit optional presentation metadata. Verify their original outcome unchanged;
            // when metadata is present, compare it to the authoritative replay as well.
            actual = actual with
            {
                BeforeGadgets = outcome.BeforeGadgets.IsDefault ? default : actual.BeforeGadgets,
                Events = actual.Events.Select((item, index) => item with
                {
                    CopyEdges = outcome.Events[index].CopyEdges.IsDefault ? default : item.CopyEdges,
                    AwardedSpins = outcome.Events[index].AwardedSpins is null ? null : item.AwardedSpins
                }).ToImmutableArray()
            };
            return replay.Exhausted && JsonSerializer.Serialize(actual) == JsonSerializer.Serialize(outcome);
        }
        catch (Exception error) when (error is ArgumentException or InvalidOperationException or OverflowException)
        {
            return false;
        }
    }

    private sealed class RecordedRandom(IGameRandomSource source)
    {
        internal List<CipherProtocolDraw> Draws { get; } = [];
        internal int Next(int maximum)
        {
            var result = source.Next(maximum);
            if (result < 0 || result >= maximum) throw new InvalidOperationException("The random source returned an invalid index.");
            Draws.Add(new(maximum, result));
            return result;
        }
    }

    private sealed class ReplayRandom(ImmutableArray<CipherProtocolDraw> draws) : IGameRandomSource
    {
        private int index;
        internal bool Exhausted => index == draws.Length;
        public int Next(int maximumExclusive)
        {
            if (draws.IsDefault || index >= draws.Length || draws[index] is not { } entry || entry.MaximumExclusive != maximumExclusive)
                throw new InvalidOperationException("The draw receipt does not match this engine execution.");
            index++;
            return entry.Value;
        }
    }
}

internal sealed class CipherProtocolSpinWork(string[][] board, Func<int, int> next,
    CipherProtocolGadgetState[] gadgets, List<string> banned, string mathModelId = CipherProtocolDefinition.MathModelId)
{
    internal string MathModelId { get; } = mathModelId;
    internal string[][] Board { get; } = board;
    internal Func<int, int> Next { get; } = next;
    internal CipherProtocolGadgetState[] Gadgets { get; } = gadgets;
    internal List<string> Banned { get; } = banned;
    internal int[] Multipliers { get; } = Enumerable.Repeat(1, CipherProtocolDefinition.ReelCount).ToArray();
    internal List<CipherProtocolEvent> Events { get; } = [];
    internal ImmutableArray<ImmutableArray<string>> Snapshot() =>
        Board.Select(reel => reel.ToImmutableArray()).ToImmutableArray();
    internal GridPosition[] Positions(string symbol) =>
        Enumerable.Range(0, Board.Length).SelectMany(reel => Enumerable.Range(0, Board[reel].Length)
            .Where(row => Board[reel][row] == symbol).Select(row => new GridPosition(reel, row))).ToArray();
    internal void Emit(string type, ImmutableArray<ImmutableArray<string>> before,
        IEnumerable<GridPosition> positions, int? reel = null, string? gadget = null,
        int? charge = null, bool? elite = null, long? amountCents = null, int? remainingSpins = null, string? message = null,
        IEnumerable<CipherProtocolIntelStack>? intelStacks = null, IEnumerable<CipherProtocolCellDrop>? drops = null,
        IEnumerable<GridPosition>? refillPositions = null, IEnumerable<CipherProtocolCopyEdge>? copyEdges = null,
        int? awardedSpins = null) =>
        Events.Add(new(Events.Count, type, before, Snapshot(), positions.ToImmutableArray(), Multipliers.ToImmutableArray(),
            reel, gadget, charge, elite, amountCents, remainingSpins, message)
        {
            IntelStacks = intelStacks?.ToImmutableArray() ?? [], Drops = drops?.ToImmutableArray() ?? [],
            RefillPositions = refillPositions?.ToImmutableArray() ?? [],
            CopyEdges = copyEdges?.ToImmutableArray() ?? default,
            AwardedSpins = awardedSpins
        });
}
