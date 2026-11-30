using System.Collections.Frozen;
using FortuneForge.Games.Abstractions.Analytics;
using FortuneForge.Server.Admin.Management;

namespace FortuneForge.Server.Activity;

/// <summary>Release-owned analytics registration; browser input cannot introduce a canonical game.</summary>
internal static class GameAnalyticsCatalog
{
    // Preserve historical analytics identities and explicitly catalogued paid slots.
    // Untracked arcade metadata does not imply completed-round reporting support.
    internal static IReadOnlySet<string> GameIds { get; } = GameAnalyticsOutbox.GameIds
        .Concat(AdminManagementCatalog.Games.Where(game => game.Category == "slots").Select(game => game.Id))
        .ToFrozenSet(StringComparer.Ordinal);

    internal static GameAnalyticsOutboxDocument? Create(GameAnalyticsSettlement value) =>
        GameAnalyticsOutbox.Create(value, GameIds);
}
