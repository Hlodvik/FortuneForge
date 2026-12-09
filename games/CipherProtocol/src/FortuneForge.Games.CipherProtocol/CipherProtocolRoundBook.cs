using System.Collections.Immutable;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace FortuneForge.Games.CipherProtocol;

/// <summary>Immutable weighted original native cycles. The selected seed owns the complete paid round.</summary>
public static class CipherProtocolRoundBook
{
    public const string BookId = "cipher-protocol-round-book-v1";
    public const string SourceMathModelId = CipherProtocolDefinition.NativeMathModelId;
    public const string CanonicalEntrySha256 = "b54960b686118113e925fdacbf68714d6d9235fb7a8fce3d975f755eb5ce60e9";
    private static readonly Lazy<BookData> Data = new(Load);
    public sealed record Entry(uint Seed, int Weight, long CycleAwardTenths);
    public static ImmutableArray<Entry> Entries => Data.Value.Entries;
    public static int TotalWeight => Data.Value.Cumulative[^1];

    public static int Select(int choice)
    {
        if ((uint)choice >= (uint)TotalWeight) throw new ArgumentOutOfRangeException(nameof(choice));
        var index = Array.BinarySearch(Data.Value.Cumulative, choice + 1);
        return index >= 0 ? index : ~index;
    }

    internal static Entry GetEntry(int index)
    {
        if ((uint)index >= (uint)Entries.Length)
            throw new ArgumentException("The saved Nightwire book entry is invalid.", nameof(index));
        return Entries[index];
    }

    private static BookData Load()
    {
        using var stream = typeof(CipherProtocolRoundBook).Assembly.GetManifestResourceStream(
            "FortuneForge.Games.CipherProtocol.round-book-v1.json") ??
            throw new InvalidOperationException("The qualified Nightwire round book is missing.");
        var file = JsonSerializer.Deserialize<BookFile>(stream, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        if (file?.BookId != BookId || file.Entries is not { Length: > 0 } entries ||
            entries.Any(entry => entry is null || entry.Weight <= 0 || entry.CycleAwardTenths < 0 ||
                entry.CycleAwardTenths > CipherProtocolDefinition.BonusWinCapMultiplier * 10) ||
            entries.Select(entry => entry.Seed).Distinct().Count() != entries.Length)
            throw new InvalidOperationException("The qualified Nightwire round book is invalid.");
        var canonical = string.Join("\n", entries.Select(entry =>
            FormattableString.Invariant($"{entry.Seed}:{entry.Weight}:{entry.CycleAwardTenths}")));
        if (Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))) != CanonicalEntrySha256)
            throw new InvalidOperationException("The immutable Nightwire round book does not match its qualified content.");
        var cumulative = new int[entries.Length];
        for (var index = 0; index < entries.Length; index++)
            cumulative[index] = checked((index > 0 ? cumulative[index - 1] : 0) + entries[index].Weight);
        if (cumulative[^1] != 30_000_000 ||
            entries.Sum(entry => checked((long)entry.Weight * entry.CycleAwardTenths)) != 290_100_000L ||
            entries.Sum(entry => checked((long)entry.Weight * entry.CycleAwardTenths * entry.CycleAwardTenths)) != 1_132_715_526_960L ||
            entries.Where(entry => entry.CycleAwardTenths > 0).Sum(entry => entry.Weight) != 6_000_000 ||
            entries.Where(entry => entry.CycleAwardTenths == 150_000).Sum(entry => entry.Weight) != 9)
            throw new InvalidOperationException("The Nightwire round book fails its exact distribution contract.");
        return new(entries.ToImmutableArray(), cumulative);
    }

    private sealed record BookFile(string BookId, Entry[] Entries);
    private sealed record BookData(ImmutableArray<Entry> Entries, int[] Cumulative);
}
