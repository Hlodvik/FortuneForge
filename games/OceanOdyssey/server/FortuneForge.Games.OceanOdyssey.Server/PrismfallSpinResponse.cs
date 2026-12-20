namespace FortuneForge.Games.OceanOdyssey.Server;

/// <summary>Only settled presentation data can cross the public spin boundary.</summary>
public sealed record PrismfallSpinResponse(Guid SpinId, string GameId, string EngineVersion,
    long WagerPoints, decimal PointValueInCents, long ChargedWagerCents,
    decimal SlotsCreditsBalance, long AwardPoints, PrismfallStep[] Steps)
{
    internal static PrismfallSpinResponse From(OceanOdysseyRoundResult result)
    {
        if (result.Round is null || result.Features is null)
            throw new InvalidOperationException("A Prismfall response requires a settled round.");
        return Capture(result.Round, result.Wallet.BalanceAfterCents);
    }

    internal static PrismfallSpinResponse Capture(OceanOdysseyPreparedRound round, long balanceCents)
    {
        var spin = round.Prismfall ?? throw new InvalidOperationException("The saved spin belongs to a different engine.");
        var version = round.Request.EngineVersion ?? throw new InvalidOperationException("Missing Prismfall version.");
        return new(spin.SpinId, OceanOdysseyEngine.GameId, version,
            spin.Outcome.WagerPoints, PrismfallEngine.RulesFor(version).PointValueInCents, round.WagerCents,
            balanceCents / 100m, spin.Outcome.AwardPoints, spin.Outcome.Steps);
    }
}
