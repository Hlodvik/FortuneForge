using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

internal static class CipherProtocolGadgets
{
    internal static void Activate(CipherProtocolSpinWork work, int reel, bool isBonus)
    {
        var gadget = work.Gadgets[reel];
        var before = work.Snapshot();
        switch (gadget.Kind)
        {
            case "EMP":
            {
                var columns = gadget.Elite ? new[] { reel, (reel + 1) % work.Board.Length } : [reel];
                var positions = columns.SelectMany(column => Enumerable.Range(0, work.Board[column].Length)
                    .Select(row => new GridPosition(column, row))).ToArray();
                foreach (var position in positions) work.Board[position.Reel][position.Row] = "WILD";
                work.Emit("wilds-added", before, positions, reel, gadget.Kind, elite: gadget.Elite,
                    message: "EMP converted its target columns to wilds");
                break;
            }
            case "DRONE":
            {
                var candidates = Enumerable.Range(0, work.Board.Length).SelectMany(column => Enumerable.Range(0, work.Board[column].Length)
                    .Where(row => CipherProtocolDefinition.PayingSymbols.Contains(work.Board[column][row]))
                    .Select(row => new GridPosition(column, row))).ToList();
                var positions = new List<GridPosition>();
                for (var count = 0; count < (gadget.Elite ? 4 : 2) && candidates.Count > 0; count++)
                {
                    var index = work.Next(candidates.Count);
                    var position = candidates[index];
                    candidates.RemoveAt(index);
                    positions.Add(position);
                    work.Board[position.Reel][position.Row] = "WILD";
                }
                work.Emit("wilds-added", before, positions, reel, gadget.Kind, elite: gadget.Elite,
                    message: "Drone placed distinct targeted wilds");
                break;
            }
            case "HACKER":
                work.Multipliers[reel] = gadget.Elite ? 3 : 2;
                work.Emit("ways-expanded", before, Enumerable.Range(0, work.Board[reel].Length).Select(row => new GridPosition(reel, row)),
                    reel, gadget.Kind, elite: gadget.Elite, message: $"Reel ways multiplied by {work.Multipliers[reel]}");
                break;
            case "LASER":
            {
                var removed = CipherProtocolDefinition.BannableSymbols.Where(symbol => !work.Banned.Contains(symbol))
                    .Take(gadget.Elite ? 2 : 1).ToArray();
                work.Banned.AddRange(removed);
                var positions = Enumerable.Range(0, work.Board.Length).SelectMany(column => Enumerable.Range(0, work.Board[column].Length)
                    .Where(row => removed.Contains(work.Board[column][row]))
                    .Select(row => new GridPosition(column, row))).ToArray();
                if (work.MathModelId == CipherProtocolDefinition.LegacyMathModelId)
                    foreach (var position in positions)
                        work.Board[position.Reel][position.Row] = CipherProtocolDefinition.DrawSymbol(work.Next, work.Banned, ordinaryOnly: true);
                work.Emit("symbols-removed", before, positions, reel, gadget.Kind, elite: gadget.Elite,
                    message: removed.Length == 0 ? "All eligible symbol types already removed" :
                        $"{string.Join(", ", removed)} removed for the rest of {(isBonus ? "this bonus" : "this spin")}");
                if (work.MathModelId != CipherProtocolDefinition.LegacyMathModelId)
                    CipherProtocolCollection.DropAndRefill(work, positions, reel, gadget.Kind, gadget.Elite);
                break;
            }
            case "DECOY":
            {
                var existing = work.Positions("WILD");
                var targets = new HashSet<GridPosition>();
                var edges = new List<CipherProtocolCopyEdge>();
                var direction = gadget.Elite ? 0 : work.Next(2) == 0 ? -1 : 1;
                void AddTarget(GridPosition from, int targetReel)
                {
                    var to = new GridPosition(targetReel, from.Row);
                    targets.Add(to);
                    if (work.Board[to.Reel][to.Row] != "WILD") edges.Add(new(from, to));
                }
                foreach (var position in existing)
                {
                    if ((gadget.Elite || direction == -1) && position.Reel > 0) AddTarget(position, position.Reel - 1);
                    if ((gadget.Elite || direction == 1) && position.Reel < work.Board.Length - 1) AddTarget(position, position.Reel + 1);
                }
                var positions = targets.Where(position => work.Board[position.Reel][position.Row] != "WILD")
                    .OrderBy(position => position.Reel).ThenBy(position => position.Row).ToArray();
                foreach (var position in positions) work.Board[position.Reel][position.Row] = "WILD";
                work.Emit("wilds-copied", before, positions, reel, gadget.Kind, elite: gadget.Elite,
                    message: $"Decoy copied the existing wild snapshot {(gadget.Elite ? "both ways" : direction == -1 ? "left" : "right")} without recursion",
                    copyEdges: edges);
                break;
            }
            default:
                throw new InvalidOperationException("Unknown Nightwire gadget.");
        }
    }
}
