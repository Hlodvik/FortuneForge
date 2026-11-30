using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

internal static class CipherProtocolCollection
{
    private static bool IsCollected(string symbol) => symbol is "INTEL" or "SCATTER" or "CHIP";

    internal static void CollectAndRefill(CipherProtocolSpinWork work)
    {
        var collected = Enumerable.Range(0, work.Board.Length).SelectMany(reel => Enumerable.Range(0, work.Board[reel].Length)
            .Where(row => IsCollected(work.Board[reel][row])).Select(row => new GridPosition(reel, row))).ToArray();
        if (collected.Length == 0) return;
        var before = work.Snapshot();
        work.Emit("specials-collected", before, collected, message: "Special symbols collected before gadget resolution");
        DropAndRefill(work, collected);
    }

    internal static void DropAndRefill(CipherProtocolSpinWork work, IReadOnlyCollection<GridPosition> removed,
        int? sourceReel = null, string? gadget = null, bool? elite = null)
    {
        if (removed.Count == 0) return;
        var before = work.Snapshot();
        var removedCells = removed.ToHashSet();
        var drops = new List<CipherProtocolCellDrop>();
        var refills = new List<GridPosition>();
        for (var reel = 0; reel < work.Board.Length; reel++)
        {
            var survivors = work.Board[reel].Select((symbol, row) => (Symbol: symbol, Row: row))
                .Where(cell => !removedCells.Contains(new GridPosition(reel, cell.Row))).ToArray();
            var empty = work.Board[reel].Length - survivors.Length;
            for (var index = 0; index < survivors.Length; index++)
            {
                var target = empty + index;
                work.Board[reel][target] = survivors[index].Symbol;
                if (survivors[index].Row != target)
                    drops.Add(new(reel, survivors[index].Row, target, survivors[index].Symbol));
            }
            for (var row = 0; row < empty; row++)
            {
                work.Board[reel][row] = CipherProtocolDefinition.DrawSymbol(work.Next, work.Banned, ordinaryOnly: true);
                refills.Add(new(reel, row));
            }
        }
        var affected = removed.Concat(drops.Select(drop => new GridPosition(drop.Reel, drop.ToRow))).Concat(refills).Distinct();
        work.Emit("symbols-dropped", before, affected, sourceReel, gadget, elite: elite,
            message: "Remaining symbols dropped and paying symbols refilled",
            drops: drops, refillPositions: refills);
    }
}
