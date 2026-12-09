using System.Numerics;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

/// <summary>Stable PCG-XSH-RR32 stream used to reproduce a versioned book's original native rounds.</summary>
public sealed class CipherProtocolBookRandom : IGameRandomSource
{
    private const ulong Multiplier = 6364136223846793005UL;
    private const ulong Increment = 109UL; // Fixed PCG stream 54.
    private ulong state;

    public CipherProtocolBookRandom(uint seed)
    {
        NextUInt32();
        state = unchecked(state + seed);
        NextUInt32();
    }

    public uint NextUInt32()
    {
        var before = state;
        state = unchecked(before * Multiplier + Increment);
        return BitOperations.RotateRight((uint)(((before >> 18) ^ before) >> 27), (int)(before >> 59));
    }

    public int Next(int maximumExclusive)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maximumExclusive);
        var bound = (uint)maximumExclusive;
        var threshold = unchecked(0u - bound) % bound;
        while (true)
        {
            var value = NextUInt32();
            if (value >= threshold) return (int)(value % bound);
        }
    }
}
