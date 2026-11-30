using System.Collections.Immutable;
using FortuneForge.Games.Slots;

namespace FortuneForge.Games.CipherProtocol;

internal static class CipherProtocolWins
{
    internal static long AvailableBudget(long wagerCents, CipherProtocolBonusState? bonus) =>
        checked(wagerCents * CipherProtocolDefinition.BonusWinCapMultiplier - (bonus?.TotalWinCents ?? 0));

    internal static ImmutableArray<CipherProtocolWin> Evaluate(string[][] board, int[] multiplicities, long wagerCents)
    {
        var wins = ImmutableArray.CreateBuilder<CipherProtocolWin>();
        foreach (var symbol in CipherProtocolDefinition.PayingSymbols)
        {
            var reels = 0;
            long ways = 1;
            var positions = ImmutableArray.CreateBuilder<GridPosition>();
            for (var reel = 0; reel < board.Length; reel++)
            {
                var matching = Enumerable.Range(0, board[reel].Length)
                    .Where(row => board[reel][row] == symbol || board[reel][row] == "WILD").ToArray();
                if (matching.Length == 0) break;
                ways = checked(ways * matching.Length * multiplicities[reel]);
                positions.AddRange(matching.Select(row => new GridPosition(reel, row)));
                reels++;
            }
            if (reels < 3) continue;
            if (ways <= 0) continue;
            var rate = CipherProtocolDefinition.Rate(symbol, reels);
            var amount = checked((long)(wagerCents * rate * ways));
            wins.Add(new(symbol, reels, ways, rate, amount, positions.ToImmutable()));
        }
        long nativeWildWays = 1;
        for (var reel = 0; reel < board.Length; reel++)
            nativeWildWays = checked(nativeWildWays * board[reel].Count(symbol => symbol == "WILD") * multiplicities[reel]);
        if (nativeWildWays > 0)
        {
            var rate = CipherProtocolDefinition.Rate(CipherProtocolDefinition.PayingSymbols[^1], CipherProtocolDefinition.ReelCount);
            var positions = board.SelectMany((reel, index) => reel.Select((symbol, row) => (symbol, row))
                .Where(cell => cell.symbol == "WILD").Select(cell => new GridPosition(index, cell.row))).ToImmutableArray();
            wins.Add(new("WILD", CipherProtocolDefinition.ReelCount, nativeWildWays, rate,
                checked((long)(wagerCents * rate * nativeWildWays)), positions));
        }
        return wins.ToImmutable();
    }

    internal static ImmutableArray<CipherProtocolWin> Limit(ImmutableArray<CipherProtocolWin> wins, long available)
    {
        var result = ImmutableArray.CreateBuilder<CipherProtocolWin>();
        foreach (var win in wins)
        {
            var amount = Math.Min(win.AmountCents, available);
            if (amount > 0) result.Add(win with { AmountCents = amount });
            available -= amount;
        }
        return result.ToImmutable();
    }
}
