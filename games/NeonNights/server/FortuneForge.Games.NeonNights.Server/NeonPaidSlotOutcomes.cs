using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Runtime;

namespace FortuneForge.Games.NeonNights.Server;

public sealed class NeonPaidSlotOutcomes(IGameRandomSource random)
{
    public PaidSlotOutcomeResponse Resolve(PaidSlotOutcomeRequest request)
    {
        var options = PaidNeonSpinOptions.Read(request);
        var mathVersion = NeonPlayPolicy.ResolveFeatureMathVersion(options.MathVersion);
        if (request.MathModelId is not null || request.FreeSpinFeatureMode is { } featureMode &&
            (!request.IsFreeSpin || !NeonPlayPolicy.IsFeatureMode(featureMode)) ||
            NeonArcadeSlotDefinitions.UsesOutcomeBook(mathVersion) && request.IsFreeSpin &&
                !NeonCarRoundState.IsCarPlay(true, request.FreeSpinFeatureMode))
            throw new ArgumentException("The admitted Neon Nights feature or math model is invalid.");

        var outcome = new NeonNightsEngine(random, mathVersion).Spin(request.WagerPoints, request.PlayerId, request.SpecialBoostApplied,
            request.EnergyBalance, request.FreeSpinFeatureMode, request.PityMissesBefore,
            request.IsFreeSpin, options.IsDiscoPlay, options.DiscoMultiplier ?? NeonDiscoCascade.InitialMultiplier,
            options.DiscoSpinsRemaining ?? NeonArcadeSlotDefinitions.DiscoPlaySpins);
        return PaidSlotOutcomeResponse.Create(request, "neon-nights", outcome);
    }
}
