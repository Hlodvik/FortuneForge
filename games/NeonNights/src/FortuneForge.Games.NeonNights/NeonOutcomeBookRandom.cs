using FortuneForge.Games.Slots;

namespace FortuneForge.Games.NeonNights;

// The weighted cryptographic ticket selects this versioned native draw sequence.
// Explicit initial stops are part of the book; later draws drive Disco refills.
internal sealed class NeonOutcomeBookRandom : IGameRandomSource
{
    private uint state;
    private readonly IReadOnlyList<int>? stops;
    private int cursor;

    internal NeonOutcomeBookRandom(uint seed, IReadOnlyList<int>? reelStops = null)
    {
        if (seed == 0) throw new ArgumentOutOfRangeException(nameof(seed));
        if (reelStops is not null && reelStops.Count != 5) throw new ArgumentException("Five native stops are required.", nameof(reelStops));
        state = seed;
        stops = reelStops;
    }

    public int Next(int maximumExclusive)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maximumExclusive);
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        var value = stops is not null && cursor < stops.Count ? stops[cursor] : (int)(state % (uint)maximumExclusive);
        cursor++;
        if (value < 0 || value >= maximumExclusive) throw new InvalidOperationException("A book stop lies outside its native strip.");
        return value;
    }
}
