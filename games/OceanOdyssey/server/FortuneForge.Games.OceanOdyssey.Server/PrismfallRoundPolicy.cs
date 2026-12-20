using System.Text.Json;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Persistence;

namespace FortuneForge.Games.OceanOdyssey.Server;

internal sealed record PrismfallDraw(int Bound, int Value);
internal sealed record PrismfallSpin(Guid SpinId, DateTime GeneratedAtUtc, string RulesSha256,
    PrismfallOutcome Outcome, PrismfallDraw[] Draws);

internal static class PrismfallRoundPolicy
{
    internal static OceanOdysseyPreparedRound Prepare(string account, OceanOdysseyRoundRequest request,
        ClassicSlotRoundState before, DateTime started, GameRequestObservation? observation, IGameRandomSource random)
    {
        if (request.EngineVersion != PrismfallEngine.EngineVersion)
            throw new ArgumentException("Refresh Prismfall to load the current rules.");
        var version = ValidateTerms(request, before);
        var recording = new Recording(random);
        var outcome = new PrismfallEngine(recording).Spin(request.WagerPoints);
        var spin = new PrismfallSpin(Guid.NewGuid(), started, PrismfallEngine.RulesSha256, outcome, [.. recording.Draws]);
        var round = new OceanOdysseyPreparedRound(Guid.NewGuid(), account, request, before, null, null,
            Digest(account, request, spin), Cents(request.WagerPoints, version), Cents(outcome.AwardPoints, version),
            false, started, observation) { Prismfall = spin };
        Validate(round);
        return round;
    }

    private static string ValidateTerms(OceanOdysseyRoundRequest request, ClassicSlotRoundState before)
    {
        if (request.UseFreeSpin || request.UseSpecialBoost)
            throw new ArgumentException("Prismfall accepts only a paid wager. Respins settle within that wager.");
        if (before.Carry is not null || before.LegacyRemaining != 0 || before.NativeRemaining != 0)
            throw new OceanOdysseyFreeSpinsRequiredException();
        var version = request.EngineVersion ?? throw new GameWalletUnavailableException();
        PrismfallEngine.ValidateWager(request.WagerPoints, version);
        return version;
    }

    // Verify the recorded sequence without reading fresh entropy on retry or historical inspection.
    internal static void Validate(OceanOdysseyPreparedRound round)
    {
        try
        {
            var version = ValidateTerms(round.Request, round.Before);
            if (round.Prismfall is not { } spin || spin.SpinId == Guid.Empty || round.AdmissionId == Guid.Empty ||
                string.IsNullOrWhiteSpace(round.AccountId) || !OceanOdysseyRoundRequest.IsValidOperationId(round.Request.OperationId) ||
                round.HistoricalEngine is not null || round.HistoricalProgress is not null || round.SpendsLegacy ||
                spin.GeneratedAtUtc.Kind != DateTimeKind.Utc || spin.GeneratedAtUtc != round.StartedAtUtc ||
                spin.RulesSha256 != PrismfallEngine.RulesSha256For(version) || spin.Outcome.WagerPoints != round.Request.WagerPoints ||
                round.WagerCents != Cents(round.Request.WagerPoints, version) ||
                round.PayoutCents != Cents(spin.Outcome.AwardPoints, version) ||
                round.OutcomeSha256 != Digest(round.AccountId, round.Request, spin))
                throw new GameWalletUnavailableException();

            var replay = new Replay(spin.Draws);
            var outcome = new PrismfallEngine(replay).Replay(round.Request.WagerPoints, version);
            if (!replay.Complete || round.OutcomeSha256 != Digest(round.AccountId, round.Request, spin with { Outcome = outcome }))
                throw new GameWalletUnavailableException();
        }
        catch (Exception error) when (error is ArgumentException or InvalidOperationException or
            OverflowException or NullReferenceException)
        {
            throw new GameWalletUnavailableException(error);
        }
    }

    private static long Cents(long points, string version)
    {
        var value = points * PrismfallEngine.RulesFor(version).PointValueInCents;
        if (value < 0 || value != decimal.Truncate(value)) throw new GameWalletUnavailableException();
        return checked((long)value);
    }

    private static string Digest(string account, OceanOdysseyRoundRequest request, PrismfallSpin spin) =>
        GameSecurityEventDocuments.Hash(JsonSerializer.Serialize(new { gameId = OceanOdysseyEngine.GameId,
            account, request, spin }, RoundAuditCapture.Json));

    private sealed class Recording(IGameRandomSource source) : IGameRandomSource
    {
        internal List<PrismfallDraw> Draws { get; } = [];
        public int Next(int maximumExclusive)
        {
            var value = source.Next(maximumExclusive);
            if (value < 0 || value >= maximumExclusive) throw new GameWalletUnavailableException();
            Draws.Add(new(maximumExclusive, value));
            return value;
        }
    }

    private sealed class Replay(PrismfallDraw[] draws) : IGameRandomSource
    {
        private int offset;
        internal bool Complete => offset == draws.Length;
        public int Next(int maximumExclusive)
        {
            if (Complete) throw new GameWalletUnavailableException();
            var draw = draws[offset++];
            if (draw.Bound != maximumExclusive || draw.Value < 0 || draw.Value >= maximumExclusive)
                throw new GameWalletUnavailableException();
            return draw.Value;
        }
    }
}
