using System.Text.Json;
using FortuneForge.Games.ArcaneArchives;
using FortuneForge.Games.NeonNights;
using FortuneForge.Games.Slots;
using FortuneForge.Games.GodsOfOlympus.Server;
using FortuneForge.Server.Controllers;
using FortuneForge.Server.GameWorkers;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace FortuneForge.Server.Tests.Slots;

public sealed class PaidSlotWorkerWireTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public void LegacyArcaneHostOptionsRetainTheirWireShapeAndReadBack()
    {
        var options = new PaidArcaneSpinOptions(ArcaneArchivesEngine.PreviousPotionEngineVersion, true,
            new(1, "MANDRAKE_ROOT", 4));
        var legacy = new LegacyOptions(false, null, options);
        var request = CreateRequest(ArcaneArchivesEngine.GameId);
        var incoming = FromLegacy(request, legacy);
        Assert.Equal(options, PaidArcaneSpinOptions.Read(incoming));

        var current = options.WriteTo(request);
        var serialized = JsonSerializer.SerializeToElement(current, Json);
        Assert.False(serialized.TryGetProperty("gameOptions", out _));
        Assert.False(serialized.GetProperty("arcane").GetProperty("potion").TryGetProperty("variantId", out _));
        Assert.Equal(legacy, serialized.Deserialize<LegacyOptions>(Json));
        Assert.Empty(request.GameOptions);
    }

    [Theory]
    [InlineData(false, null)]
    [InlineData(true, 2)]
    public void LegacyNeonHostOptionsRetainTheirWireShapeAndReadBack(bool isDisco, int? multiplier)
    {
        var request = CreateRequest(NeonArcadeSlotDefinitions.GameId);
        var legacy = new LegacyOptions(isDisco, multiplier, null);
        var options = new PaidNeonSpinOptions(isDisco, multiplier);
        Assert.Equal(options, PaidNeonSpinOptions.Read(FromLegacy(request, legacy)));

        var serialized = JsonSerializer.SerializeToElement(options.WriteTo(request), Json);
        Assert.False(serialized.TryGetProperty("gameOptions", out _));
        Assert.Equal(isDisco, serialized.GetProperty("isNeonDiscoPlay").GetBoolean());
        Assert.Equal(legacy, serialized.Deserialize<LegacyOptions>(Json));
    }

    [Fact]
    public void OldHostPlaceholdersStayValidAndForeignFeatureOptionsAreRejected()
    {
        var request = CreateRequest("other-slot-v1");
        PaidSlotOutcomeProtocol.ValidateRequest(FromLegacy(request, new(false, null, null)), request.GameId);
        Assert.Throws<ArgumentException>(() =>
            PaidSlotOutcomeProtocol.ValidateRequest(FromLegacy(request, new(true, 2, null)), request.GameId));

        var arcane = new PaidArcaneSpinOptions(ArcaneArchivesEngine.EngineVersion, false, null);
        var neonRequest = CreateRequest(NeonArcadeSlotDefinitions.GameId);
        Assert.Throws<ArgumentException>(() => PaidNeonSpinOptions.Read(arcane.WriteTo(neonRequest)));
    }

    [Fact]
    public void NeonCodecPreservesWebJsonNumberAndPropertyNameHandling()
    {
        var request = CreateRequest(NeonArcadeSlotDefinitions.GameId);
        var wire = JsonSerializer.Serialize(request, Json);
        wire = wire[..^1] + """ ,"IsNeonDiscoPlay":true,"NeonDiscoMultiplier":"3"}""";
        var legacy = JsonSerializer.Deserialize<PaidSlotOutcomeRequest>(wire, Json)!;

        Assert.Equal(new PaidNeonSpinOptions(true, 3), PaidNeonSpinOptions.Read(legacy));
    }

    [Fact]
    public void MalformedOwnedOptionsAreReportedAsInvalidAdmissions()
    {
        var request = CreateRequest(NeonArcadeSlotDefinitions.GameId);
        var wire = JsonSerializer.Serialize(request, Json);
        wire = wire[..^1] + """ ,"isNeonDiscoPlay":"yes"}""";
        var malformed = JsonSerializer.Deserialize<PaidSlotOutcomeRequest>(wire, Json)!;

        Assert.Throws<ArgumentException>(() => PaidNeonSpinOptions.Read(malformed));
    }

    [Fact]
    public async Task PreparedGatewayPreservesPackageOwnedIntentWithoutInterpretingItsFields()
    {
        const string game = "gods-of-olympus-v1";
        const string operation = "opaque-package-intent-001";
        var incoming = JsonSerializer.Deserialize<SpinRequest>("""
            {"gameId":"gods-of-olympus-v1","wagerPoints":12,"useFreeSpin":true,
             "useSpecialBoost":false,"god":"poseidon","futurePackageOption":{"choice":"owned-by-package"}}
            """, Json)!;
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Development" });
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            [$"GameWorkers:{game}:Url"] = "http://127.0.0.1:54321",
            [$"GameWorkers:{game}:SigningKey"] = Convert.ToBase64String(Enumerable.Repeat((byte)7, 32).ToArray())
        });
        var transport = new CaptureRequest();
        using var http = new HttpClient(transport);
        var worker = new GameWorkerClient(http, builder.Configuration, builder.Environment, TimeProvider.System,
            NullLogger<GameWorkerClient>.Instance);
        var context = new DefaultHttpContext();
        context.Request.Path = PreparedSlotWorkerRegistry.PublicSpinPath;
        var response = await SlotWorkerGateway.PostAsync(worker, context, game, "isolated-gateway-player",
            PreparedSlotWorkerRegistry.PublicSpinPath, incoming, operation, default);
        Assert.Equal(200, response.StatusCode);
        Assert.Equal(operation, transport.Operation);
        Assert.Equal(PreparedSlotWorkerRegistry.PublicSpinPath, transport.Path);
        var actual = JsonSerializer.Deserialize<OlympusPaidSpinCommand>(transport.Body!, Json)!;
        Assert.Equal("poseidon", actual.God);
        Assert.Equal(12, actual.WagerPoints);
        Assert.True(actual.UseFreeSpin);
        using var forwarded = JsonDocument.Parse(transport.Body!);
        Assert.Equal("owned-by-package", forwarded.RootElement.GetProperty("futurePackageOption").GetProperty("choice").GetString());
        Assert.False(forwarded.RootElement.TryGetProperty("packageParameters", out _));
    }

    private sealed class CaptureRequest : HttpMessageHandler
    {
        public string? Body { get; private set; }
        public string? Path { get; private set; }
        public string? Operation { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Body = await request.Content!.ReadAsStringAsync(token);
            Path = request.RequestUri!.AbsolutePath;
            Operation = request.Headers.GetValues("Idempotency-Key").Single();
            return new(System.Net.HttpStatusCode.OK)
            {
                Content = new StringContent("{\"forwarded\":true}", System.Text.Encoding.UTF8, "application/json")
            };
        }
    }

    private static PaidSlotOutcomeRequest CreateRequest(string gameId) =>
        new(Guid.NewGuid(), gameId, "player", 12, false, false, 0, null, 0, null);

    private static PaidSlotOutcomeRequest FromLegacy(PaidSlotOutcomeRequest request, LegacyOptions legacy)
    {
        var common = JsonSerializer.SerializeToElement(request, Json);
        var oldOptions = JsonSerializer.SerializeToElement(legacy, Json);
        var wire = common.EnumerateObject().Concat(oldOptions.EnumerateObject())
            .ToDictionary(property => property.Name, property => property.Value);
        return JsonSerializer.Deserialize<PaidSlotOutcomeRequest>(JsonSerializer.Serialize(wire, Json), Json)!;
    }

    private sealed record LegacyOptions(bool IsNeonDiscoPlay, int? NeonDiscoMultiplier, PaidArcaneSpinOptions? Arcane);
}
