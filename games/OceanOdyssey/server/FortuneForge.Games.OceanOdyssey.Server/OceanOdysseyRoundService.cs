using FortuneForge.Games.Abstractions.Wallet;

namespace FortuneForge.Games.OceanOdyssey.Server;

public sealed class OceanOdysseyRoundService(OceanOdysseyRoundStore rounds, IGameWalletClient wallet, IGameWalletAccountReader accounts)
{
    public async Task<OceanOdysseyRoundStateReply> ReadStateAsync(string accountId, CancellationToken cancellationToken)
    {
        var balance = await accounts.GetStateAsync(accountId, cancellationToken);
        return await rounds.ReadStateAsync(accountId, balance, cancellationToken);
    }

    public async Task<OceanOdysseyRoundResult> SpinAsync(string accountId, OceanOdysseyRoundRequest request, bool allowStart,
        CancellationToken cancellationToken)
    {
        // Retired cash engines may only finish or replay an indexed admission.
        // Previously earned Ocean Odyssey bonus spins still consume the original persisted entitlement.
        var historical = request.EngineVersion is PrismfallEngine.LegacyEngineVersion or
            PrismfallEngine.PreviousEngineVersion or PrismfallEngine.SevenLineEngineVersion ||
            request.EngineVersion is null && !request.UseFreeSpin;
        try
        {
            return await rounds.SpinAsync(accountId, request, allowStart && !historical, wallet, accounts, cancellationToken);
        }
        catch (OceanOdysseyRoundPausedException) when (historical)
        {
            throw new OceanOdysseyRoundConflictException("The game has changed. Refresh Prismfall before spinning.");
        }
    }
}
