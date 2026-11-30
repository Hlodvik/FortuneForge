using System.Net;
using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.CipherProtocol.LocalHarness;
using FortuneForge.Games.CipherProtocol.Server;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://127.0.0.1:5287");
builder.Configuration["CipherProtocol:AllowNewPaidRounds"] = "true";
builder.Services.AddSingleton<ICipherProtocolRoundStore, InMemoryCipherProtocolRoundStore>();
builder.Services.AddSingleton<LocalTestWallet>();
builder.Services.AddSingleton<IGameWalletClient>(provider => provider.GetRequiredService<LocalTestWallet>());
builder.Services.AddSingleton<IGameWalletAccountReader>(provider => provider.GetRequiredService<LocalTestWallet>());
builder.Services.AddCipherProtocolPaidGame();
var app = builder.Build();
app.Use(async (context, next) =>
{
    var host = context.Request.Host.Host;
    if (context.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip) ||
        !(host == "localhost" || IPAddress.TryParse(host, out var address) && IPAddress.IsLoopback(address)))
    { context.Response.StatusCode = 403; return; }
    context.Response.Headers["X-FortuneForge-Local-Test-Funds"] = "true";
    await next();
});
app.MapGet("/healthz", () => Results.Ok(new
    { accountId = LocalTestWallet.AccountId, label = "Local test funds", testFundsOnly = true, productionEngine = true }));
app.MapCipherProtocolPaidRounds(_ => LocalTestWallet.AccountId);
await app.RunAsync();
