using System.Collections.Immutable;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FortuneForge.Games.CipherProtocol;
using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.Tests;

public sealed class CipherProtocolLaserMathTests
{
    private const string LegacyId = "cipher-protocol-math-v1";
    private static readonly Guid SpinId = Guid.Parse("395abf86-3796-4461-a5fe-46f4a8bbe5bc");
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public void OriginalV1LaserArchiveRetainsItsBytesReplayAndPayout()
    {
        var json = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "laser-decoy-math-v1.json"));
        Assert.Equal("1711607375fe8259ccadb3f0179543d1878c6f0f9221bbf226305d1d77c15c16",
            Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(json))));
        var archived = JsonSerializer.Deserialize<ArchivedRound>(json, Json)!;
        Assert.Equal(json, JsonSerializer.Serialize(archived, Json));
        var actual = new CipherProtocolEngine(new LaserRandom()).Spin(100, archived.Before, SpinId);
        Assert.Equal(JsonSerializer.Serialize(archived.Outcome, Json), JsonSerializer.Serialize(actual, Json));
        Assert.True(CipherProtocolEngine.VerifyReplay(archived.Before, archived.Outcome));
    }

    [Theory]
    [InlineData(LegacyId, 0, 97_200)]
    [InlineData(CipherProtocolDefinition.PreviousMathModelId, 1, 129_600)]
    public void LaserMovesWildBeforeDecoyOnlyForTheNewMath(string model, int wildRow, long expectedWin)
    {
        var before = Before(model);
        var outcome = new CipherProtocolEngine(new LaserRandom()).Spin(100, before, SpinId);
        var copied = Assert.Single(outcome.Events.Where(item => item.Type == "wilds-copied"));
        Assert.Equal(new CipherProtocolCopyEdge(new(0, wildRow), new(1, wildRow)), Assert.Single(copied.CopyEdges));
        Assert.Equal(expectedWin, outcome.WinCents);
        Assert.Equal(28, outcome.Receipt.Draws.Length);
        Assert.Equal(model, outcome.MathModelId);
        Assert.Equal(model, outcome.State.MathModelId);
        Assert.Equal(model, outcome.Receipt.MathModelId);
        var removal = Assert.Single(outcome.Events.Where(item => item.Type == "symbols-removed"));
        var gravity = outcome.Events.Where(item => item.Type == "symbols-dropped" && item.Gadget == "LASER").ToArray();
        if (model == LegacyId) Assert.Empty(gravity);
        else
        {
            var drop = Assert.Single(gravity);
            Assert.Equal(removal.Sequence + 1, drop.Sequence);
            Assert.Equal(JsonSerializer.Serialize(removal.BeforeBoard), JsonSerializer.Serialize(removal.AfterBoard));
            Assert.Contains(new CipherProtocolCellDrop(0, 0, 1, "WILD"), drop.Drops);
            Assert.Contains(new GridPosition(0, 0), drop.RefillPositions);
            Assert.True(drop.Sequence < copied.Sequence);
        }
        Assert.True(CipherProtocolEngine.VerifyReplay(before, outcome));
        Assert.False(CipherProtocolEngine.VerifyReplay(before with
        {
            MathModelId = model == LegacyId ? CipherProtocolDefinition.PreviousMathModelId : LegacyId
        }, outcome));
    }

    [Fact]
    public void EliteLaserCompactsTheUnionOnceAndRefillsAtTheTopInStableOrder()
    {
        string[][] board =
        [
            ["A", "TEN", "RADIO", "J"], ["TEN", "J", "TEN", "J"],
            ["DEVICE", "CASH", "CHARGE", "GRENADE"],
            ["CASH", "CASH", "CASH", "CASH"], ["CASH", "CASH", "CASH", "CASH"]
        ];
        var draws = 0;
        var work = new CipherProtocolSpinWork(board, maximum => { draws++; Assert.Equal(62, maximum); return 0; },
            [new(null, 0, false), new(null, 0, false), new(null, 0, false), new("LASER", 3, true), new(null, 0, false)], []);
        CipherProtocolGadgets.Activate(work, 3, true);
        Assert.Equal(new[] { "Q", "Q", "A", "RADIO" }, work.Board[0]);
        Assert.Equal(new[] { "Q", "Q", "Q", "Q" }, work.Board[1]);
        Assert.Equal(new[] { "DEVICE", "CASH", "CHARGE", "GRENADE" }, work.Board[2]);
        Assert.Equal(new[] { "TEN", "J" }, work.Banned);
        Assert.Equal(6, draws);
        Assert.Equal(2, work.Events.Count);
        var removal = work.Events[0];
        var gravity = work.Events[1];
        Assert.Equal(6, removal.Positions.Length);
        Assert.Equal("LASER", gravity.Gadget);
        Assert.Equal(new[] { new CipherProtocolCellDrop(0, 0, 2, "A"), new CipherProtocolCellDrop(0, 2, 3, "RADIO") }, gravity.Drops);
        Assert.Equal(6, gravity.RefillPositions.Length);
        Assert.All(gravity.RefillPositions, cell => Assert.Equal("Q", gravity.AfterBoard[cell.Reel][cell.Row]));
    }

    [Fact]
    public void LaserWithoutMatchingCellsDoesNotInventGravityOrDraws()
    {
        var work = new CipherProtocolSpinWork(Enumerable.Range(0, 5).Select(_ => new[] { "DEVICE", "CASH", "CHARGE", "GRENADE" }).ToArray(),
            _ => throw new InvalidOperationException("No refill draw expected."),
            [new("LASER", 3, false), new(null, 0, false), new(null, 0, false), new(null, 0, false), new(null, 0, false)], []);
        CipherProtocolGadgets.Activate(work, 0, false);
        Assert.Empty(Assert.Single(work.Events).Positions);
        Assert.Equal("symbols-removed", work.Events[0].Type);
    }

    [Fact]
    public void UnsupportedMathFailsBeforeRandomness()
    {
        var invalid = Before("cipher-protocol-math-unknown");
        Assert.Throws<ArgumentException>(() => new CipherProtocolEngine(new ForbiddenRandom()).Spin(100, invalid));
    }

    private static CipherProtocolState Before(string mathModelId) => new(7, mathModelId,
        new(8, 8, 100, 0,
            [new(null, 0, false), new(null, 0, false), new(null, 0, false), new("LASER", 2, false), new("DECOY", 2, false)], []));

    private sealed record ArchivedRound(CipherProtocolState Before, CipherProtocolSpinOutcome Outcome);
    private sealed class ForbiddenRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new InvalidOperationException("Randomness must not be used.");
    }

    private sealed class LaserRandom : IGameRandomSource
    {
        private static readonly string[][] Board =
        [
            ["WILD", "TEN", "CASH", "CASH"], ["CASH", "RADIO", "CASH", "CASH"],
            ["CASH", "CASH", "CASH", "CASH"], ["INTEL", "CASH", "CASH", "CASH"],
            ["INTEL", "CASH", "CASH", "CASH"]
        ];
        private int index;
        public int Next(int maximumExclusive)
        {
            if (index < 20)
            {
                var symbol = Board[index / 4][index % 4];
                index++;
                return CipherProtocolDefinition.SymbolWeights.TakeWhile(entry => entry.Symbol != symbol).Sum(entry => entry.Weight);
            }
            index++;
            return maximumExclusive == 2 ? 1 : 0;
        }
    }
}
