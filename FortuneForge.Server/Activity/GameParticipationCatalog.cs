using System.Collections.Frozen;
using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Games.CipherProtocol.Server;
using FortuneForge.Server.Admin.Management;

namespace FortuneForge.Server.Activity;

/// <summary>Release-owned participation metadata, including games without financial analytics.</summary>
internal static class GameParticipationCatalog
{
    internal static IReadOnlySet<string> GameIds { get; } = AcceptedGameParticipationDocuments.GameIds
        .Concat(AdminManagementCatalog.Games.Select(game => game.Id)).ToFrozenSet(StringComparer.Ordinal);

    // These packages commit their own witness. This is identity metadata, not a legacy wire adapter.
    internal static IReadOnlyDictionary<string, string> NativeSlotIds { get; } = new Dictionary<string, string>
    {
        [CipherProtocolPaidContract.GameId] = CipherProtocolAnalytics.CanonicalGameId,
    }.ToFrozenDictionary(StringComparer.Ordinal);

    internal static (string DocOwnerKey, string GameId, Dictionary<string, object> Fields) Create(
        string userId, string canonicalGameId, DateTime acceptedAtUtc) =>
        AcceptedGameParticipationDocuments.Create(userId, canonicalGameId, acceptedAtUtc, GameIds);
}
