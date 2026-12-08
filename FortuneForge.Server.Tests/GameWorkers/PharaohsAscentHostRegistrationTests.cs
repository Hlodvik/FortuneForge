using System.Text.Json;
using FortuneForge.Games.Hosting;
using FortuneForge.Games.PharaohsAscent;
using FortuneForge.Games.PharaohsAscent.Server;
using FortuneForge.Server.Accounts.Security;
using FortuneForge.Server.Configuration;
using FortuneForge.Server.GameWorkers;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace FortuneForge.Server.Tests.GameWorkers;

public sealed class PharaohsAscentHostRegistrationTests
{
    [Fact]
    public async Task Production_route_forwards_the_Tomb_POST_to_the_same_package_as_paid_spin_and_state()
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            EnvironmentName = "Production",
            ApplicationName = typeof(FortuneForgeStartup).Assembly.GetName().Name,
            ContentRootPath = AppContext.BaseDirectory,
        });
        using var policies = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "backend-host.json")));
        builder.Configuration.AddInMemoryCollection(policies.RootElement.GetProperty("host").EnumerateObject()
            .Select(setting => new KeyValuePair<string, string?>(setting.Name, setting.Value.GetString())));
        // Inspect the production pipeline without starting workers or reaching a wallet.
        builder.Configuration["GoogleCloud:ProjectId"] = "demo-pharaoh-host-registration";
        builder.Configuration["Payments:Provider"] = "mock";
        builder.AddFortuneForge();
        await using var app = builder.Build();
        app.UseFortuneForgePipeline();

        var endpoint = Assert.Single(((IEndpointRouteBuilder)app).DataSources.SelectMany(source => source.Endpoints)
            .OfType<RouteEndpoint>(), route => route.RoutePattern.RawText == PharaohsAscentPaidRouteContract.ActionPath);
        Assert.Equal(HttpMethods.Post, Assert.Single(endpoint.Metadata.GetRequiredMetadata<HttpMethodMetadata>().HttpMethods));
        Assert.Equal(RateLimitPolicies.SlotSpins, endpoint.Metadata.GetRequiredMetadata<EnableRateLimitingAttribute>().PolicyName);
        var routeMetadata = endpoint.Metadata.GetRequiredMetadata<GameWorkerPublicRoute>();
        Assert.Equal(PharaohsAscentPaidRouteContract.ActionPath, routeMetadata.PathPrefix);
        Assert.Equal(PharaohsAscentPaidRouteContract.AuditGameId, routeMetadata.AuditGameId);

        var request = new DefaultHttpContext();
        request.Request.Method = HttpMethods.Post;
        request.Request.Path = PharaohsAscentPaidRouteContract.ActionPath;
        request.SetEndpoint(endpoint);
        var worker = Assert.IsType<PackagedGameWorkerForwarding.PackagedGame>(
            PackagedGameWorkerForwarding.MatchGame(request, builder.Configuration));
        Assert.Equal(PharaohsAscentEngine.GameId, worker.Id);
        Assert.False(worker.AllowLocalFallback);

        var prepared = Assert.IsType<PreparedSlotWorkerRoute>(PreparedSlotWorkerRegistry.Find(worker.Id));
        Assert.True(builder.Configuration.GetValue<bool>(prepared.EnabledSetting));
        Assert.Equal(PharaohsAscentPaidRouteContract.SpinPath, prepared.SpinPath);
        Assert.Equal(PharaohsAscentPaidRouteContract.StatePath, prepared.StatePath);
    }
}
