using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

/// <summary>Selects original complete native-v2 cycles without altering their boards, features or awards.</summary>
internal static class CipherProtocolRoundBookEngine
{
    private static readonly Guid ReconstructionId = Guid.Parse("235c2897-dfe2-4ddd-9354-c0ce236ce6fd");

    internal static CipherProtocolSpinOutcome Spin(IGameRandomSource random, long wagerCents,
        CipherProtocolState before, Guid spinId)
    {
        CipherProtocolDraw? selection = null;
        var spinIndex = before.RoundPlan?.NextSpinIndex ?? 0;
        int entryIndex;
        if (before.RoundPlan is { } plan) entryIndex = plan.EntryIndex;
        else
        {
            var maximum = CipherProtocolRoundBook.TotalWeight;
            var value = random.Next(maximum);
            if ((uint)value >= (uint)maximum)
                throw new InvalidOperationException("The random source returned an invalid index.");
            selection = new(maximum, value);
            entryIndex = CipherProtocolRoundBook.Select(value);
        }
        var reconstructed = Reconstruct(entryIndex, wagerCents, spinIndex, spinId);
        if (!SameBonus(before.Bonus, reconstructed.Before.Bonus))
            throw new ArgumentException("The saved Nightwire bonus does not match its round plan.", nameof(before));
        var native = reconstructed.Outcome;
        var next = new CipherProtocolState(checked(before.Version + 1), before.MathModelId, native.State.Bonus)
        {
            RoundPlan = native.State.Bonus is null ? null :
                new(CipherProtocolRoundBook.BookId, entryIndex, spinIndex + 1)
        };
        return native with
        {
            MathModelId = before.MathModelId,
            State = next,
            Receipt = new(before.MathModelId, before.Version, native.Receipt.Draws)
            {
                Book = new(CipherProtocolRoundBook.BookId, entryIndex, spinIndex, selection)
            }
        };
    }

    internal static void ValidateState(CipherProtocolState state)
    {
        // Admission also validates idle states, before the paid service reserves any wallet funds.
        _ = CipherProtocolRoundBook.TotalWeight;
        if (state.Bonus is null)
        {
            if (state.RoundPlan is not null)
                throw new ArgumentException("An idle Nightwire account cannot retain a round plan.", nameof(state));
            return;
        }
        if (state.RoundPlan is not { } plan || plan.BookId != CipherProtocolRoundBook.BookId ||
            plan.NextSpinIndex < 1 || plan.NextSpinIndex > CipherProtocolDefinition.MaximumBonusSpins ||
            state.Version < plan.NextSpinIndex)
            throw new ArgumentException("The saved Nightwire round plan is invalid.", nameof(state));
        var reconstructed = Reconstruct(plan.EntryIndex, state.Bonus.WagerCents, plan.NextSpinIndex, ReconstructionId);
        if (!SameBonus(state.Bonus, reconstructed.Before.Bonus))
            throw new ArgumentException("The saved Nightwire bonus does not match its round plan.", nameof(state));
    }

    private static ReconstructedSpin Reconstruct(int entryIndex, long wagerCents, int targetSpin, Guid spinId)
    {
        var entry = CipherProtocolRoundBook.GetEntry(entryIndex);
        var engine = new CipherProtocolEngine(new CipherProtocolBookRandom(entry.Seed));
        var state = new CipherProtocolState(0, CipherProtocolRoundBook.SourceMathModelId, null);
        ReconstructedSpin? selected = null;
        long total = 0;
        for (var index = 0; index <= CipherProtocolDefinition.MaximumBonusSpins; index++)
        {
            var outcome = engine.Spin(wagerCents, state, index == targetSpin ? spinId : ReconstructionId);
            total = checked(total + outcome.WinCents);
            if (index == targetSpin) selected = new(state, outcome);
            state = outcome.State;
            if (state.Bonus is not null) continue;
            if (total != checked(entry.CycleAwardTenths * wagerCents / 10))
                throw new InvalidOperationException("The Nightwire round book does not reproduce its declared native award.");
            return selected ?? throw new ArgumentException("The saved Nightwire round plan extends beyond its native cycle.");
        }
        throw new InvalidOperationException("The Nightwire round book exceeded the native bonus-spin limit.");
    }

    private static bool SameBonus(CipherProtocolBonusState? left, CipherProtocolBonusState? right) =>
        left is null ? right is null : right is not null && left.RemainingSpins == right.RemainingSpins &&
        left.TotalAwardedSpins == right.TotalAwardedSpins && left.WagerCents == right.WagerCents &&
        left.TotalWinCents == right.TotalWinCents && left.Gadgets.SequenceEqual(right.Gadgets) &&
        left.BannedSymbols.SequenceEqual(right.BannedSymbols);

    private sealed record ReconstructedSpin(CipherProtocolState Before, CipherProtocolSpinOutcome Outcome);
}
