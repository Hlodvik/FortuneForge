using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Games.Hosting;

namespace FortuneForge.Games.PackagedGame.Server;

internal static class GameWorkerModule
{
    internal const string GameId = CipherProtocolPaidContract.GameId;
    internal static void Configure(WebApplicationBuilder builder)
    {
        builder.Services.AddCipherProtocolPaidGame();
        builder.Services.AddGameWalletClient(GameId);
    }
    internal static void Map(WebApplication app, GameWorkerAccountResolver resolveUserId) =>
        app.MapCipherProtocolPaidRounds(resolveUserId.Invoke);
}
