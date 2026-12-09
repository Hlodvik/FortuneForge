using System.Collections.Immutable;
using System.Text.Json.Serialization;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

public sealed record CipherProtocolGadgetState(string? Kind, int Charge, bool Elite);
public sealed record CipherProtocolIntelStack(int Reel, int Row, int Amount);
public sealed record CipherProtocolCellDrop(int Reel, int FromRow, int ToRow, string Symbol);
public sealed record CipherProtocolCopyEdge(GridPosition From, GridPosition To);

public sealed record CipherProtocolBonusState(int RemainingSpins, int TotalAwardedSpins,
    long WagerCents, long TotalWinCents, ImmutableArray<CipherProtocolGadgetState> Gadgets,
    ImmutableArray<string> BannedSymbols);

public sealed record CipherProtocolState(int Version, string MathModelId, CipherProtocolBonusState? Bonus)
{
    public static CipherProtocolState Initial { get; } = new(0, CipherProtocolDefinition.MathModelId, null);
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CipherProtocolBookPlan? RoundPlan { get; init; }
}

public sealed record CipherProtocolBookPlan(string BookId, int EntryIndex, int NextSpinIndex);
public sealed record CipherProtocolBookReceipt(string BookId, int EntryIndex, int SpinIndex,
    CipherProtocolDraw? Selection);

public sealed record CipherProtocolWin(string Symbol, int Reels, long Ways, decimal Rate,
    long AmountCents, ImmutableArray<GridPosition> Positions);

public sealed record CipherProtocolEvent(int Sequence, string Type,
    ImmutableArray<ImmutableArray<string>> BeforeBoard,
    ImmutableArray<ImmutableArray<string>> AfterBoard,
    ImmutableArray<GridPosition> Positions,
    ImmutableArray<int> ReelMultipliers,
    int? Reel = null, string? Gadget = null, int? Charge = null, bool? Elite = null,
    long? AmountCents = null, int? RemainingSpins = null, string? Message = null)
{
    public ImmutableArray<CipherProtocolIntelStack> IntelStacks { get; init; } = [];
    public ImmutableArray<CipherProtocolCellDrop> Drops { get; init; } = [];
    public ImmutableArray<GridPosition> RefillPositions { get; init; } = [];
    // Omit absent metadata so previously archived event JSON retains its original digest.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public ImmutableArray<CipherProtocolCopyEdge> CopyEdges { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? AwardedSpins { get; init; }
}

public sealed record CipherProtocolDraw(int MaximumExclusive, int Value);
public sealed record CipherProtocolDrawReceipt(string MathModelId, int PriorStateVersion,
    ImmutableArray<CipherProtocolDraw> Draws)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CipherProtocolBookReceipt? Book { get; init; }
}

public sealed record CipherProtocolSpinOutcome(Guid SpinId, string GameId, string MathModelId,
    long WagerCents, bool IsBonusSpin, ImmutableArray<ImmutableArray<string>> Board,
    ImmutableArray<int> ReelMultipliers, long WinCents, ImmutableArray<CipherProtocolWin> WinningWays,
    ImmutableArray<CipherProtocolEvent> Events, CipherProtocolState State,
    CipherProtocolDrawReceipt Receipt)
{
    // Absent in older archives; omission preserves their original serialized outcome digest.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public ImmutableArray<CipherProtocolGadgetState> BeforeGadgets { get; init; }
}
