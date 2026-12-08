using System.Text.Json;
using FortuneForge.Games.GodsOfOlympus;

string Option(string key, string fallback) => args.FirstOrDefault(value => value.StartsWith($"--{key}=", StringComparison.Ordinal))?.Split('=', 2)[1] ?? fallback;
var spins = int.Parse(Option("spins", "100000"));
var seed = int.Parse(Option("seed", "20261202"));
var wager = long.Parse(Option("wager", "12"));
var version = Option("version", GodsOfOlympusEngine.EngineVersion);
var gods = Option("gods", "zeus,poseidon,hades").Split(',');
var output = Option("output", "");
var tokenText = Option("token", "");
var baseTokenText = Option("base-token", "");
int? token = tokenText.Length == 0 ? null : int.Parse(tokenText);
int? baseToken = baseTokenText.Length == 0 ? null : int.Parse(baseTokenText);
GodsOfOlympusEngine.ValidateWager(wager, false);
if (spins < 100 || gods.Any(god => !OlympusDivineState.IsGod(god))) throw new ArgumentException("Invalid qualification arguments.");
var reports = gods.AsParallel().AsOrdered().Select(god => Measure(god, spins, seed, wager, version, token, baseToken)).ToArray();
var report = new { engineVersion = version, paidSpinsPerPolicy = spins, seed, wagerPoints = wager,
    targetRtp = OlympusQualifiedMath.TargetRtp, referenceVolatility = "High; numerical variance is not published",
    method = "Production tumble evaluator and the same pure Council progression called by the paid server. Complete paid cycles include every triggered bonus. Fixed seed is test-only; no wallet or production account is used. 50 contiguous batch means provide an approximate 95% interval, not certified RTP.", reports };
var json = JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true });
if (output.Length > 0) { Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!); File.WriteAllText(output, json + Environment.NewLine); }
Console.WriteLine(json);

static object Measure(string god, int spins, int seed, long wager, string version, int? token, int? baseToken)
{
    var random = new Random(seed);
    var baseModel = baseToken is { } baseWeight ? new OlympusQualifiedMath(null, baseWeight, version == OlympusTumbleRules.CouncilEngineVersion) : OlympusQualifiedMath.For(null, version);
    var bonusModel = token is { } weight ? new OlympusQualifiedMath(god, weight) : OlympusQualifiedMath.For(god,
        version == OlympusTumbleRules.CouncilEngineVersion ? version : OlympusTumbleRules.QualifiedEngineVersion);
    OlympusTumbleOutcome Resolve(long amount, OlympusDivineContext context) => version == OlympusTumbleRules.CouncilEngineVersion && (token is not null || baseToken is not null)
        ? OlympusTumbleRules.ResolveQualified(amount, random.Next, context, context.IsBonus ? bonusModel : baseModel)
        : OlympusTumbleRules.Resolve(version, amount, false, random.Next, context);
    var state = OlympusDivineState.Empty;
    var returns = new double[spins];
    long basePoints = 0, bonusPoints = 0, bonusSpins = 0, councils = 0;
    var baseHits = 0;
    var baseBelowWager = 0;
    var baseOneToTwo = 0;
    var baseTwoToEight = 0;
    var baseEightPlus = 0;
    var baseMultiplierWins = 0;
    var baseMultiplierLandings = 0;
    for (var paid = 0; paid < spins; paid++)
    {
        var paidOutcome = Resolve(wager, new(false, null, 1, 0, 0, 0));
        state = OlympusDivineState.Advance(state, wager, paidOutcome, version);
        var cycle = paidOutcome.TotalPoints;
        basePoints += cycle;
        if (cycle > 0) baseHits++;
        if (cycle > 0 && cycle < wager) baseBelowWager++;
        else if (cycle >= wager && cycle < wager * 2) baseOneToTwo++;
        else if (cycle >= wager * 2 && cycle < wager * 8) baseTwoToEight++;
        else if (cycle >= wager * 8) baseEightPlus++;
        if (paidOutcome.InitialReels.Concat(paidOutcome.Steps.SelectMany(step => step.Reels)).SelectMany(reel => reel).Any(symbol => symbol.StartsWith('X'))) baseMultiplierLandings++;
        if (paidOutcome.Multiplier > 1 && cycle > 0) baseMultiplierWins++;
        if (paidOutcome.TotalPoints != paidOutcome.BaseTotalPoints * paidOutcome.Multiplier)
            throw new InvalidOperationException("Base multiplier award does not reconcile.");
        if (state.Remaining > 0) councils++;
        while (state.Remaining > 0)
        {
            var context = new OlympusDivineContext(true, state.God ?? god, state.Multiplier, state.Played, state.Remaining, state.AwardedPoints);
            var outcome = Resolve(state.WagerPoints, context);
            state = OlympusDivineState.Advance(state, wager, outcome, version);
            cycle += outcome.TotalPoints; bonusPoints += outcome.TotalPoints; bonusSpins++;
        }
        returns[paid] = cycle / (double)wager;
    }
    var mean = returns.Average();
    var sd = Math.Sqrt(returns.Sum(value => (value - mean) * (value - mean)) / (spins - 1));
    var batches = Enumerable.Range(0, 50).Select(index => returns.Skip(index * spins / 50).Take((index + 1) * spins / 50 - index * spins / 50).Average()).ToArray();
    var half = 1.96 * Math.Sqrt(batches.Sum(value => (value - mean) * (value - mean)) / 49 / 50);
    double Rate(double threshold) => returns.Count(value => value >= threshold) / (double)spins;
    var sorted = returns.Order().ToArray();
    double Quantile(double quantile) => sorted[Math.Min(spins - 1, (int)(quantile * spins))];
    Console.Error.WriteLine($"{version} {god}: RTP {mean:P3} +/- {half:P3}; SD {sd:F3}x; {spins:N0} paid cycles.");
    return new { god, candidateTokenWeight = token, candidateBaseTokenWeight = baseToken, rtp = mean, confidence95Lower = mean - half, confidence95Upper = mean + half,
        standardDeviationWagers = sd, baseRtp = basePoints / (double)(spins * wager), bonusRtp = bonusPoints / (double)(spins * wager),
        baseHitRate = baseHits / (double)spins, completeCycleHitRate = returns.Count(value => value > 0) / (double)spins,
        baseBelowWagerRate = baseBelowWager / (double)spins, baseOneToTwoWagerRate = baseOneToTwo / (double)spins,
        baseTwoToEightWagerRate = baseTwoToEight / (double)spins, baseEightPlusRate = baseEightPlus / (double)spins,
        baseMultiplierLandingRate = baseMultiplierLandings / (double)spins, baseMultiplierWinRate = baseMultiplierWins / (double)spins,
        win8xRate = Rate(8), win25xRate = Rate(25), win100xRate = Rate(100), win1000xRate = Rate(1000),
        maximumObservedWagers = sorted[^1], medianWagers = Quantile(.5), percentile95Wagers = Quantile(.95), percentile99Wagers = Quantile(.99), bonusSpins, councils };
}
