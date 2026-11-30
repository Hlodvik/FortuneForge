using System.Security.Cryptography;
using FortuneForge.Games.Hosting;
using FortuneForge.Games.Slots;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FortuneForge.Games.CipherProtocol.Server;

public static class CipherProtocolRegistration
{
    public static IServiceCollection AddCipherProtocolPaidGame(this IServiceCollection services)
    {
        services.AddOptions<CipherProtocolPaidOptions>().BindConfiguration("CipherProtocol");
        services.TryAddSingleton(TimeProvider.System);
        services.TryAddSingleton<IGameRandomSource, CipherProtocolCryptographicRandom>();
        services.TryAddSingleton<CipherProtocolEngine>();
        services.TryAddSingleton<ICipherProtocolRoundStore, FirestoreCipherProtocolRoundStore>();
        services.TryAddScoped<CipherProtocolRoundService>();
        return services;
    }
}

public sealed class CipherProtocolCryptographicRandom : IGameRandomSource
{
    public int Next(int maximumExclusive) => RandomNumberGenerator.GetInt32(maximumExclusive);
}
