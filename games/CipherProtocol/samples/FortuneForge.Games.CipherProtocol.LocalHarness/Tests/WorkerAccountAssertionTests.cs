using System.Net;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Games.Hosting;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.LocalHarness.Tests;

public sealed class WorkerAccountAssertionTests
{
    [Theory]
    [InlineData(false, 200)]
    [InlineData(true, 403)]
    public async Task ExpectedAccountHeaderIsBoundToTheAuthenticatedWorkerAssertion(bool tampered, int status)
    {
        var key = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32);
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Configuration["GameWorker:SigningKey"] = Convert.ToBase64String(key);
        await using var app = builder.Build();
        app.UseGameWorkerAuthentication(CipherProtocolPaidContract.GameId);
        app.MapGet("/probe", (HttpContext context) => Results.Ok(new
        {
            accountId = GameWorkerAuthentication.GetAccountId(context),
            expectedAccount = context.Request.Headers[GameWorkerAuthentication.ExpectedAccountHeader].ToString()
        }));
        await app.StartAsync();
        using var message = new HttpRequestMessage(HttpMethod.Get, "/probe");
        message.Headers.Add(GameWorkerAuthentication.ExpectedAccountHeader, tampered ? "another-account" : LocalTestWallet.AccountId);
        message.Headers.Add(GameWorkerAuthentication.AssertionHeader, GameWorkerAuthentication.CreateAssertion(
            CipherProtocolPaidContract.GameId, LocalTestWallet.AccountId, "GET", "/probe", [], key, DateTimeOffset.UtcNow,
            headers: new Dictionary<string, string> { [GameWorkerAuthentication.ExpectedAccountHeader] = LocalTestWallet.AccountId }));
        using var response = await app.GetTestClient().SendAsync(message);
        Assert.Equal((HttpStatusCode)status, response.StatusCode);
        if (!tampered) Assert.Contains(LocalTestWallet.AccountId, await response.Content.ReadAsStringAsync());
    }
}
