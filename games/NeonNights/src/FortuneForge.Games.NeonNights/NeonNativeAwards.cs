using FortuneForge.Games.Slots;

namespace FortuneForge.Games.NeonNights;

// Native award arithmetic shared by paid play, replay and offline book authoring.
internal static class NeonNativeAwards
{
    internal static SpinPayout? FullBoardJackpot(IReadOnlyList<IReadOnlyList<string>> reels, long wager)
    {
        if (reels.Count != 5 || reels.Any(reel => reel.Count is not (4 or 7)) ||
            reels.Any(reel => reel.Count != reels[0].Count || reel.Any(symbol => symbol != "BANANA"))) return null;
        var positions = reels.SelectMany((reel, column) => reel.Select((_, row) => new GridPosition(column, row))).ToArray();
        var amount = checked(wager * NeonPayoutSchedule.JackpotMultiplier);
        var id = NeonPayoutSchedule.JackpotAwardId;
        return new(amount, [new(id, amount, [new(new(id, "BANANA", positions.Length, positions, []),
            NeonPayoutSchedule.JackpotMultiplier, amount)])]);
    }

    internal static SpinPayout Quantize(SpinPayout payout, long wager, decimal? exactTotal = null)
    {
        if (payout.TotalPoints == 0) return payout;
        var quantum = checked(wager * NeonPayoutSchedule.ReturnQuantum);
        var target = checked((long)Math.Round(Math.Round((exactTotal ?? payout.TotalPoints) / quantum,
            MidpointRounding.AwayFromZero) * quantum, MidpointRounding.AwayFromZero));
        if (target == payout.TotalPoints) return payout;
        var matches = payout.Paylines.SelectMany(line => line.Matches).ToArray();
        if (matches.Sum(match => match.AmountPoints) != payout.TotalPoints)
            throw new InvalidOperationException("Native awards must reconcile before rounding.");
        var exact = matches.Select(match => checked(match.AmountPoints * (decimal)target / payout.TotalPoints)).ToArray();
        var amounts = exact.Select(amount => checked((long)decimal.Floor(amount))).ToArray();
        var remaining = checked((int)(target - amounts.Sum()));
        foreach (var index in Enumerable.Range(0, amounts.Length)
                     .OrderByDescending(index => exact[index] - amounts[index]).ThenBy(index => index).Take(remaining))
            amounts[index]++;
        var cursor = 0;
        var lines = payout.Paylines.Select(line =>
        {
            var priced = line.Matches.Select(match => match with { AmountPoints = amounts[cursor++] })
                .Where(match => match.AmountPoints > 0).ToArray();
            return line with { AmountPoints = priced.Sum(match => match.AmountPoints), Matches = priced };
        }).Where(line => line.AmountPoints > 0).ToArray();
        return new(target, lines);
    }

    internal static SpinPayout QuantizeDisco(SpinPayout payout, long wager, decimal scale) =>
        Quantize(payout, wager, payout.Paylines.SelectMany(line => line.Matches)
            .Sum(match => checked(wager * (decimal)match.Multiplier * scale)));

    internal static NeonDiscoCascadeOutcome Quantize(NeonDiscoCascadeOutcome cascade, long wager)
    {
        var steps = cascade.Steps.Select(step => step with { Payout = Quantize(step.Payout, wager) }).ToArray();
        return cascade with { Steps = steps, TotalPoints = steps.Sum(step => step.Payout.TotalPoints) };
    }
}
