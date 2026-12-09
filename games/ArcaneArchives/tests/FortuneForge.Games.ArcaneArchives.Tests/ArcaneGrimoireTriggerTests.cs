using System.Security.Cryptography;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using FortuneForge.Games.ArcaneArchives;
using FortuneForge.Games.Slots;
using FortuneForge.Games.Slots.Runtime;
using Xunit;

namespace FortuneForge.Games.ArcaneArchives.Tests;

public sealed class ArcaneGrimoireTriggerTests
{
    private const string FrozenVersion = "arcane-archives-paylines-v8";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public void FrozenV8DescriptorsKeepAllBaseAndTomeLayouts()
    {
        var reels = new[] { "arcane-archives-payline-reels-v8", "arcane-archives-tome-reels-v8" }
            .SelectMany(prefix => Enumerable.Range(0, 5).Select(shift =>
                ArcaneArchivesEngine.FindReelSet(shift == 0 ? prefix : $"{prefix}-shift-{shift}")!)).ToArray();
        var descriptor = new
        {
            Game = ArcaneArchivesEngine.CreateGame(FrozenVersion),
            Symbols = ArcaneArchivesEngine.CreateSymbolSet(),
            Paytable = ArcaneArchivesEngine.CreatePaytable(),
            Reels = reels
        };
        Assert.Equal("975EFC6D33156340CC4E45992364C23DF906B7DCC48D54980FC05F5C86B0DA67", Hash(descriptor));
    }

    [Fact]
    public void FrozenV8PaidOutcomesAndNativeReplayKeepTheirOriginalMath()
    {
        var outcomes = new List<ClassicSlotSpinOutcome>();
        var potions = new ArcanePotionBottle?[]
        {
            null,
            new(1, ArcaneTome.MandrakeRoot, 10),
            new(1, ArcaneTome.MandrakeRoot, 10) { VariantId = ArcanePotions.AstralConvergence },
            new(1, ArcaneTome.MandrakeRoot, 10) { VariantId = ArcanePotions.RuneboundElixir }
        };
        foreach (var tomeActive in new[] { false, true })
        foreach (var potion in potions)
        {
            var tome = tomeActive ? ArcaneTome.SelectPage(ArcaneTome.Empty with { GrimoireReady = true }, "herbalism", true)
                : ArcaneTome.Empty;
            var resolver = new ArcanePaidSlotOutcomes(new FixtureRandom(73));
            for (var index = 0; index < 20; index++)
            {
                var request = new PaidSlotOutcomeRequest(Guid.Parse("79ff0887-82e6-45fd-b159-0375212d32de"),
                    ArcaneArchivesEngine.GameId, "arcane-v8-frozen-fixture", 12, false, false, 0, null, 4, null);
                var options = new PaidArcaneSpinOptions(FrozenVersion, tomeActive, potion is null ? null :
                    new(potion.Id, potion.IngredientId, potion.Potency) { VariantId = potion.VariantId });
                var response = resolver.Resolve(options.WriteTo(request));
                var outcome = response.Outcome.Deserialize<ClassicSlotSpinOutcome>(Json)!;
                ArcaneNativeReplay.Validate(outcome, request.PlayerId, 12, false, FrozenVersion, tome, potion, 4);
                outcomes.Add(outcome with
                {
                    SpinId = Guid.Empty,
                    Audit = outcome.Audit with { GeneratedAtUtc = DateTime.UnixEpoch }
                });
            }
        }
        Assert.Equal("0153AFBA09B8F08F67D89F5C28CB64C042EA9FE95A4BEBBBD4FBDF83B3399DC2", Hash(outcomes));
    }

    [Fact]
    public void CurrentReelLayoutsAndPayoutDefinitionsKeepTheFrozenV8Content()
    {
        var currentGame = ArcaneArchivesEngine.CreateGame();
        var oldGame = ArcaneArchivesEngine.CreateGame(FrozenVersion);
        Assert.Equal(Hash(oldGame.Paylines), Hash(currentGame.Paylines));
        Assert.Equal(Hash(oldGame.Wagering), Hash(currentGame.Wagering));
        Assert.Equal(oldGame.Math.PaytableId, currentGame.Math.PaytableId);
        Assert.Equal(oldGame.Math.PayoutMultiplier, currentGame.Math.PayoutMultiplier);
        Assert.True(ArcaneArchivesEngine.SupportsRarePotions(FrozenVersion));
        foreach (var tome in new[] { false, true })
        for (var shift = 0; shift < 5; shift++)
        {
            var oldPrefix = tome ? "arcane-archives-tome-reels-v8" : "arcane-archives-payline-reels-v8";
            var newPrefix = tome ? ArcaneArchivesEngine.TomeReelSetId : ArcaneArchivesEngine.ReelSetId;
            var oldReels = ArcaneArchivesEngine.FindReelSet(shift == 0 ? oldPrefix : $"{oldPrefix}-shift-{shift}")!;
            var newReels = ArcaneArchivesEngine.FindReelSet(shift == 0 ? newPrefix : $"{newPrefix}-shift-{shift}")!;
            Assert.NotEqual(oldReels.Id, newReels.Id);
            Assert.Equal(Hash(oldReels.Reels), Hash(newReels.Reels));
        }
    }

    [Fact]
    public void EveryAuthoredPaylineAcceptsAThreeGrimoireRunAtAnyAdjacentReelPosition()
    {
        foreach (var payline in ArcaneArchivesEngine.CreateGame().Paylines)
        for (var start = 0; start <= payline.Count - ArcaneTome.GrimoireMatchLength; start++)
        {
            var reels = EmptyReels();
            for (var reel = start; reel < start + ArcaneTome.GrimoireMatchLength; reel++)
                reels[reel][payline[reel]] = ArcaneTome.GrimoireSymbolId;
            Assert.True(ArcaneTome.CompleteSpin(ArcaneTome.Empty, reels, false).State.GrimoireReady);
        }
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, false)]
    [InlineData(2, false)]
    [InlineData(3, true)]
    [InlineData(4, true)]
    [InlineData(5, true)]
    public void CurrentTriggerRequiresAtLeastThreeConsecutiveGrimoires(int count, bool expected)
    {
        var reels = EmptyReels();
        for (var reel = 0; reel < count; reel++) reels[reel][0] = ArcaneTome.GrimoireSymbolId;
        Assert.Equal(expected, ArcaneTome.CompleteSpin(ArcaneTome.Empty, reels, false).State.GrimoireReady);
    }

    [Fact]
    public void ScatteredGrimoiresAndAnUnauthoredLineDoNotAwakenTheTome()
    {
        var scattered = EmptyReels();
        foreach (var reel in new[] { 0, 2, 4 }) scattered[reel][0] = ArcaneTome.GrimoireSymbolId;
        Assert.False(ArcaneTome.CompleteSpin(ArcaneTome.Empty, scattered, false).State.GrimoireReady);

        var excludedLine = new[] { 2, 3, 3 };
        Assert.DoesNotContain(ArcaneArchivesEngine.CreateGame().Paylines,
            payline => payline.Take(3).SequenceEqual(excludedLine));
        var unaligned = EmptyReels();
        for (var reel = 0; reel < 3; reel++) unaligned[reel][excludedLine[reel]] = ArcaneTome.GrimoireSymbolId;
        Assert.False(ArcaneTome.CompleteSpin(ArcaneTome.Empty, unaligned, false).State.GrimoireReady);
    }

    [Theory]
    [InlineData("arcane-archives-paylines-v2")]
    [InlineData("arcane-archives-paylines-v3")]
    [InlineData("arcane-archives-paylines-v4")]
    [InlineData("arcane-archives-paylines-v5")]
    [InlineData("arcane-archives-paylines-v6")]
    [InlineData("arcane-archives-paylines-v7")]
    [InlineData(FrozenVersion)]
    public void HistoricalVersionsKeepTheirSingleGrimoireTrigger(string version)
    {
        var reels = EmptyReels();
        reels[4][3] = ArcaneTome.GrimoireSymbolId;
        Assert.True(ArcaneTome.CompleteSpin(ArcaneTome.Empty, reels, false, engineVersion: version).State.GrimoireReady);
    }

    [Fact]
    public void SavedReadinessAndBoostedIngredientsKeepTheirAwardedBehavior()
    {
        var ready = ArcaneTome.Empty with { GrimoireReady = true };
        Assert.True(ArcaneTome.SameState(ready, ArcaneTome.CompleteSpin(ready, EmptyReels(), false).State));
        var active = ArcaneTome.SelectPage(ready, "herbalism", true);
        var reels = EmptyReels();
        reels[0][0] = ArcaneTome.MandrakeRoot;
        var paid = ArcaneTome.CompleteSpin(active, reels, false);
        Assert.Equal(2, paid.IngredientsAwarded[ArcaneTome.MandrakeRoot]);
        Assert.Equal(4, paid.State.BoostedSpinsRemaining);
        var earned = ArcaneTome.CompleteSpin(active, reels, true);
        Assert.Equal(1, earned.IngredientsAwarded[ArcaneTome.MandrakeRoot]);
        Assert.Equal(5, earned.State.BoostedSpinsRemaining);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public void AnActiveTomeStillRejectsAnyGrimoireEvenBelowTheNewTriggerThreshold(int count)
    {
        var active = ArcaneTome.SelectPage(ArcaneTome.Empty with { GrimoireReady = true }, "herbalism", true);
        var reels = EmptyReels();
        for (var reel = 0; reel < count; reel++) reels[reel][0] = ArcaneTome.GrimoireSymbolId;
        Assert.Throws<InvalidOperationException>(() => ArcaneTome.CompleteSpin(active, reels, false));
    }

    [Fact]
    public void UnknownTriggerVersionsAreRejected()
    {
        Assert.Throws<ArgumentException>(() => ArcaneTome.CompleteSpin(ArcaneTome.Empty, EmptyReels(), false,
            engineVersion: "arcane-archives-paylines-unknown"));
    }

    [Fact]
    public void GeneratedSymbolGuideDescribesTheProductionGrimoireRequirement()
    {
        using var guide = JsonDocument.Parse(File.ReadAllText(GuidePath()));
        Assert.Equal(ArcaneTome.GrimoireMatchLength, guide.RootElement.GetProperty("tomeGrimoireMatchLength").GetInt32());
        Assert.Equal(ArcaneTome.BoostedSpinCount, guide.RootElement.GetProperty("tomeBoostedSpins").GetInt32());
    }

    private static List<List<string>> EmptyReels() => Enumerable.Range(0, 5)
        .Select(_ => Enumerable.Repeat("2", 4).ToList()).ToList();

    private static string GuidePath([CallerFilePath] string source = "") => Path.GetFullPath(Path.Combine(
        Path.GetDirectoryName(source)!, "../../client/FortuneForge.Games.ArcaneArchives.Client/src/assets/rules/symbol-guide.json"));

    private static string Hash<T>(T value) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(value, Json))));

    private sealed class FixtureRandom(uint seed) : IGameRandomSource
    {
        private uint state = seed;
        public int Next(int exclusiveUpperBound)
        {
            state = unchecked(state * 1664525u + 1013904223u);
            return (int)((ulong)state * (uint)exclusiveUpperBound >> 32);
        }
    }
}
