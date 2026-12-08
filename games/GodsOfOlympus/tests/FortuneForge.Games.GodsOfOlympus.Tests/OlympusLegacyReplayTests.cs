using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Xunit;

namespace FortuneForge.Games.GodsOfOlympus.Tests;

public sealed class OlympusLegacyReplayTests
{
    [Fact]
    public void EveryCapturedV5V6AndV7RoundRetainsTheDeployedOutcomeAndExactRandomDrawSequence()
    {
        using var resource = typeof(OlympusLegacyReplayTests).Assembly.GetManifestResourceStream("olympus-legacy-replay.json")!;
        using var fixture = JsonDocument.Parse(resource);
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var count = 0;
        foreach (var item in fixture.RootElement.GetProperty("cases").EnumerateArray())
        {
            var version = item.GetProperty("version").GetString()!;
            var god = item.GetProperty("god").GetString();
            var random = new Random(item.GetProperty("seed").GetInt32());
            var draws = new List<int[]>();
            int Next(int maximum) { var value = random.Next(maximum); draws.Add([maximum, value]); return value; }
            var context = new OlympusDivineContext(god is not null, god, item.GetProperty("multiplier").GetInt32(),
                item.GetProperty("played").GetInt32(), item.GetProperty("remaining").GetInt32(), item.GetProperty("previous").GetInt64());
            var outcome = OlympusTumbleRules.Resolve(version, 12, false, Next, context);
            var canonical = JsonSerializer.Serialize(outcome, options) + "\n" + JsonSerializer.Serialize(draws, options);
            var actual = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
            Assert.True(actual == item.GetProperty("sha256").GetString(), $"Deployed replay changed: {version}/{god ?? "base"}/seed {item.GetProperty("seed")}");
            count++;
        }
        Assert.Equal(168, count);
    }
}
