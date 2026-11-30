using System.Net;
using System.Net.Http.Json;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.Server;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.LocalHarness.Tests;

public sealed class PaidEndpointAuthenticationTests
{
    [Theory]
    [InlineData(false, "cipher-protocol-local-test", null, 401)]
    [InlineData(true, "another-account", null, 409)]
    [InlineData(true, null, null, 409)]
    [InlineData(true, "cipher-protocol-local-test", "cross-site", 403)]
    public async Task UntrustedAccountOrCrossSiteRequestCannotAdmitSpin(bool authenticated, string? expected,
        string? fetchSite, int status)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Configuration["CipherProtocol:AllowNewPaidRounds"] = "true";
        var wallet = new LocalTestWallet();
        builder.Services.AddSingleton<ICipherProtocolRoundStore, InMemoryCipherProtocolRoundStore>();
        builder.Services.AddSingleton<IGameWalletClient>(wallet);
        builder.Services.AddSingleton<IGameWalletAccountReader>(wallet);
        builder.Services.AddCipherProtocolPaidGame();
        await using var app = builder.Build();
        app.MapCipherProtocolPaidRounds(_ => authenticated ? LocalTestWallet.AccountId : null);
        await app.StartAsync();
        var operation = Guid.NewGuid().ToString("N");
        using var message = new HttpRequestMessage(HttpMethod.Post, CipherProtocolRoutes.SpinPath)
        {
            // An account property in browser input never participates in authentication.
            Content = JsonContent.Create(new { operationId = operation, wagerCents = 100, accountId = LocalTestWallet.AccountId })
        };
        message.Headers.Add("Idempotency-Key", operation);
        if (expected is not null) message.Headers.Add("X-FortuneForge-Expected-Account", expected);
        if (fetchSite is not null) message.Headers.Add("Sec-Fetch-Site", fetchSite);
        using var response = await app.GetTestClient().SendAsync(message);
        Assert.Equal((HttpStatusCode)status, response.StatusCode);
        Assert.Empty(wallet.JournalEntries);
    }
}
