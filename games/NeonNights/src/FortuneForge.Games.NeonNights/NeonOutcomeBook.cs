using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.NeonNights;

public sealed record NeonOutcomeBookEvidence(string BookId, string Sha256, string Key, int EntryIndex)
{
    public static string KeyForState(bool car, bool disco, int remaining, int multiplier) =>
        NeonOutcomeBook.Key(car, disco, remaining, multiplier);
}

internal sealed record NeonOutcomeBookEntry(uint Seed, IReadOnlyList<int> Stops, int Weight);
internal sealed record NeonOutcomeBookDocument(string BookId, IReadOnlyDictionary<string, NeonOutcomeBookEntry[]> Books);
internal sealed record NeonOutcomeBookSelection(NeonOutcomeBookEvidence Evidence, NeonOutcomeBookEntry Entry)
{
    internal NeonOutcomeBookRandom CreateRandom() => new(Entry.Seed, Entry.Stops);
}

internal static class NeonOutcomeBook
{
    private static readonly Lazy<(NeonOutcomeBookDocument Data, string Hash)> Loaded = new(Load);
    private static readonly ConcurrentDictionary<string, int[]> CumulativeWeights = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, string[]> RuleDocuments = new(StringComparer.Ordinal);

    internal static string Key(bool car, bool disco, int remaining, int multiplier)
    {
        if (car && disco) throw new ArgumentException("A paid play has one native mode.");
        if (!disco) return car ? "car" : "base";
        if (remaining is < 1 or > 12 || !NeonDiscoCascade.IsValidMultiplier(multiplier))
            throw new ArgumentOutOfRangeException(nameof(remaining));
        return $"disco-{remaining}-{multiplier}";
    }

    internal static NeonOutcomeBookSelection Select(IGameRandomSource random, string key)
    {
        var (data, hash) = Loaded.Value;
        if (!data.Books.TryGetValue(key, out var entries) || entries.Length == 0)
            throw new InvalidOperationException("The Neon native outcome book has not been qualified for this paid state.");
        var cumulative = CumulativeWeights.GetOrAdd(key, _ =>
        {
            var result = new int[entries.Length];
            var sum = 0;
            for (var index = 0; index < entries.Length; index++) result[index] = sum = checked(sum + entries[index].Weight);
            return result;
        });
        var ticket = checked(random.Next(cumulative[^1]) + 1);
        var selected = Array.BinarySearch(cumulative, ticket);
        if (selected < 0) selected = ~selected;
        return new(new(data.BookId, hash, key, selected), entries[selected]);
    }

    internal static NeonOutcomeBookRandom Verify(NeonOutcomeBookEvidence evidence,
        IReadOnlyList<int> stops, NeonEngineAudit audit)
    {
        var (data, hash) = Loaded.Value;
        if (evidence.BookId != data.BookId || evidence.Sha256 != hash ||
            !data.Books.TryGetValue(evidence.Key, out var entries) ||
            evidence.EntryIndex < 0 || evidence.EntryIndex >= entries.Length ||
            !entries[evidence.EntryIndex].Stops.SequenceEqual(stops))
            throw new InvalidOperationException("The captured native ticket does not match its immutable book.");
        var family = evidence.Key.StartsWith("disco-", StringComparison.Ordinal) ? "disco" : evidence.Key;
        var expected = RuleDocuments.GetOrAdd(family, CreateRuleDocuments);
        var captured = new[] { JsonSerializer.Serialize(audit.BaseGame), JsonSerializer.Serialize(audit.EffectiveGame),
            JsonSerializer.Serialize(audit.ReelSet), JsonSerializer.Serialize(audit.SymbolSet), JsonSerializer.Serialize(audit.Paytable) };
        if (!expected.SequenceEqual(captured))
            throw new InvalidOperationException("The native ticket's captured rules differ from its versioned rules.");
        var result = new NeonOutcomeBookRandom(entries[evidence.EntryIndex].Seed, stops);
        for (var reel = 0; reel < stops.Count; reel++)
            result.Next(NeonReelGenerator.GetPlayableStrip(audit.EffectiveGame, audit.ReelSet.Reels[reel]).Count);
        return result;
    }

    private static string[] CreateRuleDocuments(string family)
    {
        var source = new NeonDefinitionSource();
        var baseGame = source.GetGame(NeonArcadeSlotDefinitions.GameId)!;
        var game = family switch
        {
            "base" => baseGame,
            "car" => NeonNightsEngine.CreateEffectiveGame(baseGame, NeonArcadeBonus.PaidCarFeatureMode, true),
            "disco" => NeonDiscoDefinitions.CreateGame(baseGame),
            _ => throw new InvalidOperationException("Unknown native paid mode.")
        };
        return [JsonSerializer.Serialize(baseGame), JsonSerializer.Serialize(game),
            JsonSerializer.Serialize(source.GetReelSet(game.Math.ReelSetId)!),
            JsonSerializer.Serialize(source.GetSymbolSet(game.Symbols.SymbolSetId)!),
            JsonSerializer.Serialize(source.GetPaytable(game.Math.PaytableId)!)];
    }

    private static (NeonOutcomeBookDocument, string) Load()
    {
        using var source = typeof(NeonOutcomeBook).Assembly.GetManifestResourceStream("NeonNights.NativeBook.v22.json")
            ?? throw new InvalidOperationException("The Neon native outcome book is missing.");
        using var bytes = new MemoryStream();
        source.CopyTo(bytes);
        var payload = bytes.ToArray();
        var data = JsonSerializer.Deserialize<NeonOutcomeBookDocument>(payload, new JsonSerializerOptions
            { PropertyNameCaseInsensitive = true }) ?? throw new InvalidOperationException("Invalid native outcome book.");
        var required = new[] { "base", "car" }.Concat(from remaining in Enumerable.Range(1, 12)
            from multiplier in new[] { 1, 2, 3, 5 } select Key(false, true, remaining, multiplier)).ToArray();
        if (string.IsNullOrWhiteSpace(data.BookId) || data.Books.Count != required.Length ||
            required.Any(key => !data.Books.TryGetValue(key, out var entries) || entries.Length == 0))
            throw new InvalidOperationException("The native outcome book does not cover every paid state.");
        foreach (var entries in data.Books.Values)
        {
            if (entries.Any(entry => entry.Seed == 0 || entry.Weight <= 0 || entry.Stops.Count != 5 || entry.Stops.Any(stop => stop is < 0 or >= NeonArcadeSlotDefinitions.StopsPerReel)))
                throw new InvalidOperationException("The native outcome book contains an invalid entry.");
            _ = entries.Aggregate(0, (sum, entry) => checked(sum + entry.Weight));
        }
        return (data, Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant());
    }
}
