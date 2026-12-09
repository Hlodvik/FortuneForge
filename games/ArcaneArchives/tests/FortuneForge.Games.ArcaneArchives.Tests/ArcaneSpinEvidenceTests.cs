using System.Text.Json;
using System.Text.Json.Nodes;
using FortuneForge.Games.Abstractions.Auditing;
using FortuneForge.Games.ArcaneArchives.Server;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Runtime;
using Xunit;

namespace FortuneForge.Games.ArcaneArchives.Tests;

public sealed class ArcaneSpinEvidenceTests
{
    [Theory]
    [InlineData(ArcaneArchivesEngine.EngineVersion, false)]
    [InlineData(ArcaneArchivesEngine.PreviousRarePotionEngineVersion, true)]
    public void NativeEvidenceUsesTheAdmittedVersionForASingleGrimoire(string version, bool earnsTome)
    {
        var report = CreateReport(version, new SingleGrimoireRandom());
        using var document = JsonDocument.Parse(report.Round.Audit.PayloadJson);
        var data = document.RootElement.GetProperty("data");
        var progress = data.GetProperty("arcaneTome").GetProperty("progress").Deserialize<ArcaneTomeProgress>(RoundAuditCapture.Json)!;
        Assert.Equal(earnsTome, progress.State.GrimoireReady);
        var featureProfile = data.GetProperty("engineAudit").GetProperty("featureProfile");
        Assert.Equal(ArcaneArchivesEngine.CreateGame(version).Math.ReelSetId, featureProfile.GetProperty("baseReelSetId").GetString());
        Assert.Empty(ArcaneSpinEvidence.InspectNative(report.Round.Audit.Summary, data));
    }

    [Fact]
    public void NativeEvidenceReplaysAndBindsThePublicResultSettlementAndWalletSummary()
    {
        var report = CreateReport();
        using var document = JsonDocument.Parse(report.Round.Audit.PayloadJson);
        var data = document.RootElement.GetProperty("data");
        Assert.Empty(ArcaneSpinEvidence.InspectNative(report.Round.Audit.Summary, data));

        var changed = JsonNode.Parse(data.GetRawText())!;
        changed["settledPayout"]!["totalPoints"] = changed["settledPayout"]!["totalPoints"]!.GetValue<long>() + 1;
        using var tampered = JsonDocument.Parse(changed.ToJsonString());
        Assert.Contains(ArcaneSpinEvidence.InspectNative(report.Round.Audit.Summary, tampered.RootElement),
            finding => finding.Code == "slot-settlement-mismatch");

        var participant = Assert.Single(report.Round.Audit.Summary.Participants);
        var summary = report.Round.Audit.Summary with { Participants = [participant with { PayoutCents = participant.PayoutCents + 1 }] };
        Assert.Contains(ArcaneSpinEvidence.InspectNative(summary, data), finding => finding.Code == "slot-arcane-financial-mismatch");
    }

    [Fact]
    public void NativeReplayRejectsTamperedOutcomeEvenIfItsCopiedDigestIsRecomputed()
    {
        var report = CreateReport();
        var changed = JsonNode.Parse(report.Round.Audit.PayloadJson)!["data"]!;
        var outcome = changed["nativeArcaneRound"]!["outcome"]!.Deserialize<ClassicSlotSpinOutcome>(RoundAuditCapture.Json)!;
        var forged = outcome with { Payout = outcome.Payout with { TotalPoints = outcome.Payout.TotalPoints + 1 } };
        var hash = GameSecurityEventDocuments.Hash(JsonSerializer.Serialize(forged, RoundAuditCapture.Json));
        changed["nativeArcaneRound"]!["outcome"] = JsonSerializer.SerializeToNode(forged, RoundAuditCapture.Json);
        changed["nativeArcaneRound"]!["outcomeSha256"] = hash;
        changed["engineOutcomeSha256"] = hash;
        using var tampered = JsonDocument.Parse(changed.ToJsonString());
        Assert.Contains(ArcaneSpinEvidence.InspectNative(report.Round.Audit.Summary, tampered.RootElement),
            finding => finding.Code == "slot-arcane-native-proof-mismatch");
    }

    [Fact]
    public void RetiredHostReceiptIsUnsupportedInsteadOfPassingThroughGenericMath()
    {
        var report = CreateReport();
        var old = report.Round.Audit.Summary with { AuditorVersion = "slot-outcome-auditor-v1" };
        using var document = JsonDocument.Parse(report.Round.Audit.PayloadJson);
        var finding = Assert.Single(ArcaneSpinEvidence.InspectNative(old, document.RootElement.GetProperty("data")));
        Assert.Equal("slot-owned-evidence-unsupported", finding.Code);
        Assert.Equal("warning", finding.Severity);
    }

    private static ArcaneSpinReporting CreateReport(string? engineVersion = null, IGameRandomSource? random = null)
    {
        const long wager = 12;
        const string account = "isolated-native-audit";
        var started = DateTime.UtcNow;
        var before = new ArcaneFeatureAdmission(ArcaneTome.Empty, ArcanePotions.Empty, true);
        var request = new PaidSlotOutcomeRequest(Guid.NewGuid(), ArcaneArchivesEngine.GameId, account,
            wager, false, false, 0, null, 0, null);
        var options = new PaidArcaneSpinOptions(engineVersion ?? ArcaneArchivesEngine.EngineVersion, false, null);
        var output = new ArcanePaidSlotOutcomes(random ?? new FixtureRandom()).Resolve(options.WriteTo(request))
            .Outcome.Deserialize<ClassicSlotSpinOutcome>(RoundAuditCapture.Json)!;
        var hash = GameSecurityEventDocuments.Hash(JsonSerializer.Serialize(output, RoundAuditCapture.Json));
        var round = new ArcanePreparedRound(Guid.NewGuid(), account, new("native-audit-operation-0001", wager, false),
            before, output, hash, checked((long)(wager * output.PointValueInCents)),
            checked((long)(output.Payout.TotalPoints * output.PointValueInCents)), started);
        var features = new ArcaneFeatureSettlement(ArcaneTome.CompleteSpin(before.Tome!, output.Reels, false,
                engineVersion: output.Audit.EngineVersion),
            ArcanePotions.CompleteSpin(before.Potions!, ArcaneTome.OrderedIngredientUnits(before.Tome!, output.Reels, false),
                false, wager, allowRareRecipes: ArcaneArchivesEngine.SupportsRarePotions(output.Audit.EngineVersion)));
        return ArcaneSpinReport.Capture(round, features, 100m, "native-wallet-receipt", DateTime.UtcNow);
    }

    private sealed class FixtureRandom : IGameRandomSource
    {
        private readonly Random random = new(426);
        public int Next(int exclusiveUpperBound) => random.Next(exclusiveUpperBound);
    }

    private sealed class SingleGrimoireRandom : IGameRandomSource
    {
        private readonly Queue<int> draws = new([0,
            ArcaneArchivesEngine.CreateReelSet().Reels[0].IndexOf(ArcaneTome.GrimoireSymbolId), 0, 0, 0, 0]);
        public int Next(int exclusiveUpperBound)
        {
            Assert.True(draws.TryDequeue(out var index));
            Assert.InRange(index, 0, exclusiveUpperBound - 1);
            return index;
        }
    }
}
