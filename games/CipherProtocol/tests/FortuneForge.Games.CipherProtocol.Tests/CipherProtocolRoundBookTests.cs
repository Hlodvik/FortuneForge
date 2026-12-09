using System.Collections.Immutable;
using System.Security.Cryptography;
using System.Text.Json;
using FortuneForge.Games.CipherProtocol;
using FortuneForge.Games.Slots;
using Xunit;

namespace FortuneForge.Games.CipherProtocol.Tests;

public sealed class CipherProtocolRoundBookTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly Guid SpinId = Guid.Parse("e8c98e5b-dc40-40b4-b485-5cc93ff70bba");
    private static readonly Lazy<int> BonusEntry = new(FindBonusEntry);

    [Fact]
    public void StableRandomMatchesThePublishedPcgReferenceVector()
    {
        var random = new CipherProtocolBookRandom(42);
        Assert.Equal(new uint[] { 0xa15c02b7, 0x7b47f409, 0xba1d3330, 0x83d2f293, 0xbfa4784b, 0xcbed606e },
            Enumerable.Range(0, 6).Select(_ => random.NextUInt32()));
        Assert.Throws<ArgumentOutOfRangeException>(() => random.Next(0));
        Assert.Throws<ArgumentOutOfRangeException>(() => random.Next(-1));
        var first = new CipherProtocolBookRandom(uint.MaxValue);
        var second = new CipherProtocolBookRandom(uint.MaxValue);
        foreach (var bound in new[] { 1, 2, 3, 99, 90, 100, 30_000_000, int.MaxValue })
        {
            var value = first.Next(bound);
            Assert.InRange(value, 0, bound - 1);
            Assert.Equal(value, second.Next(bound));
        }
    }

    [Fact]
    public void FrozenPreBookV2ArchiveRetainsItsExactBytesDrawsAndAward()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "laser-decoy-math-v2.json");
        var bytes = File.ReadAllBytes(path);
        Assert.Equal("9944f4ae7be2eac23a11e56acee6b2bd78df2a07d197bf91b27a162feb23ee22",
            Convert.ToHexStringLower(SHA256.HashData(bytes)));
        var archive = JsonSerializer.Deserialize<ArchivedRound>(bytes, Json)!;
        Assert.Equal(CipherProtocolDefinition.PreviousMathModelId, archive.Before.MathModelId);
        var actual = new CipherProtocolEngine(new CapturedDraws(archive.Outcome.Receipt.Draws))
            .Spin(archive.Outcome.WagerCents, archive.Before, archive.Outcome.SpinId);
        Assert.Equal(129_600, actual.WinCents);
        Assert.Equal(28, actual.Receipt.Draws.Length);
        Assert.Equal(JsonSerializer.Serialize(archive.Outcome, Json), JsonSerializer.Serialize(actual, Json));
        Assert.Equal(System.Text.Encoding.UTF8.GetString(bytes), JsonSerializer.Serialize(archive, Json) + "\n");
        Assert.True(CipherProtocolEngine.VerifyReplay(archive.Before, actual));
        Assert.Null(actual.Receipt.Book);
        Assert.Null(actual.State.RoundPlan);
    }

    [Fact]
    public void WeightedSelectionUsesEveryDeclaredRangeWithoutAnOffByOne()
    {
        var start = 0;
        for (var index = 0; index < CipherProtocolRoundBook.Entries.Length; index++)
        {
            var entry = CipherProtocolRoundBook.Entries[index];
            Assert.Equal(index, CipherProtocolRoundBook.Select(start));
            Assert.Equal(index, CipherProtocolRoundBook.Select(start + entry.Weight - 1));
            start += entry.Weight;
        }
        Assert.Equal(CipherProtocolRoundBook.TotalWeight, start);
        Assert.Throws<ArgumentOutOfRangeException>(() => CipherProtocolRoundBook.Select(-1));
        Assert.Throws<ArgumentOutOfRangeException>(() => CipherProtocolRoundBook.Select(start));
    }

    [Theory]
    [InlineData(100)]
    [InlineData(200)]
    [InlineData(500)]
    [InlineData(1000)]
    [InlineData(2000)]
    [InlineData(5000)]
    public void SelectedOriginalBonusCycleKeepsEveryNativeAwardAndUsesOnlyOneExternalDraw(long wager)
    {
        var index = BonusEntry.Value;
        var entry = CipherProtocolRoundBook.Entries[index];
        var random = new SelectEntry(index);
        var engine = new CipherProtocolEngine(random);
        var nativeEngine = new CipherProtocolEngine(new CipherProtocolBookRandom(entry.Seed));
        var state = new CipherProtocolState(17, CipherProtocolDefinition.BookMathModelId, null);
        var native = new CipherProtocolState(0, CipherProtocolDefinition.PreviousMathModelId, null);
        long total = 0;
        var spins = 0;
        do
        {
            var before = state;
            var actual = engine.Spin(wager, before, SpinId);
            var original = nativeEngine.Spin(wager, native, SpinId);
            Assert.Equal(original.WinCents, actual.WinCents);
            Assert.Equal(JsonSerializer.Serialize(original.Board), JsonSerializer.Serialize(actual.Board));
            Assert.Equal(JsonSerializer.Serialize(original.Events), JsonSerializer.Serialize(actual.Events));
            Assert.Equal(original.Receipt.Draws.ToArray(), actual.Receipt.Draws.ToArray());
            Assert.Equal(18 + spins, actual.State.Version);
            Assert.Equal(CipherProtocolDefinition.BookMathModelId, actual.MathModelId);
            Assert.Equal(index, actual.Receipt.Book!.EntryIndex);
            Assert.Equal(spins, actual.Receipt.Book.SpinIndex);
            Assert.Equal(spins == 0, actual.Receipt.Book.Selection is not null);
            Assert.True(CipherProtocolEngine.VerifyReplay(before, actual));
            total += actual.WinCents;
            spins++;
            state = actual.State;
            native = original.State;
            if (state.Bonus is not null)
                Assert.Equal(new CipherProtocolBookPlan(CipherProtocolRoundBook.BookId, index, spins), state.RoundPlan);
            else Assert.Null(state.RoundPlan);
        } while (state.Bonus is not null);
        Assert.InRange(spins, 9, 31);
        Assert.Equal(entry.CycleAwardTenths * wager / 10, total);
        Assert.Equal(1, random.Calls);
    }

    [Fact]
    public void ForgedOrMissingBonusPlansFailBeforeExternalRandomness()
    {
        var before = StartBonus().State;
        var engine = new CipherProtocolEngine(new ForbiddenRandom());
        var plan = before.RoundPlan!;
        var invalidStates = new[]
        {
            before with { RoundPlan = null },
            before with { RoundPlan = plan with { BookId = "other-book" } },
            before with { RoundPlan = plan with { EntryIndex = -1 } },
            before with { RoundPlan = plan with { NextSpinIndex = 0 } },
            before with { RoundPlan = plan with { NextSpinIndex = 2 } },
            before with { RoundPlan = plan with { NextSpinIndex = 31 } },
            before with { Bonus = before.Bonus! with { TotalWinCents = before.Bonus.TotalWinCents + 1 } },
            before with { Bonus = null },
            before with { MathModelId = CipherProtocolDefinition.PreviousMathModelId }
        };
        foreach (var invalid in invalidStates)
            Assert.Throws<ArgumentException>(() => engine.Spin(100, invalid, SpinId));
    }

    [Fact]
    public void BookReplayRejectsChangedSelectionMetadataNativeDrawsAndAward()
    {
        var before = new CipherProtocolState(0, CipherProtocolDefinition.BookMathModelId, null);
        var outcome = StartBonus();
        var receipt = outcome.Receipt;
        var book = receipt.Book!;
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with { Receipt = receipt with { Book = null } }));
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            Receipt = receipt with { Book = book with { SpinIndex = 1 } }
        }));
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            Receipt = receipt with { Book = book with { EntryIndex = (book.EntryIndex + 1) % CipherProtocolRoundBook.Entries.Length } }
        }));
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            Receipt = receipt with { Book = book with { Selection = new(CipherProtocolRoundBook.TotalWeight, CipherProtocolRoundBook.TotalWeight) } }
        }));
        var first = receipt.Draws[0];
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with
        {
            Receipt = receipt with { Draws = receipt.Draws.SetItem(0, first with { Value = (first.Value + 1) % first.MaximumExclusive }) }
        }));
        Assert.False(CipherProtocolEngine.VerifyReplay(before, outcome with { WinCents = outcome.WinCents + 1 }));
        var bonusBefore = outcome.State;
        var bonus = new CipherProtocolEngine(new ForbiddenRandom()).Spin(100, bonusBefore, SpinId);
        Assert.False(CipherProtocolEngine.VerifyReplay(bonusBefore, bonus with
        {
            Receipt = bonus.Receipt with { Book = bonus.Receipt.Book! with { Selection = new(CipherProtocolRoundBook.TotalWeight, 0) } }
        }));
    }

    private static CipherProtocolSpinOutcome StartBonus() =>
        new CipherProtocolEngine(new SelectEntry(BonusEntry.Value))
            .Spin(100, new(0, CipherProtocolDefinition.BookMathModelId, null), SpinId);

    private static int FindBonusEntry()
    {
        for (var index = 0; index < CipherProtocolRoundBook.Entries.Length; index++)
            if (new CipherProtocolEngine(new CipherProtocolBookRandom(CipherProtocolRoundBook.Entries[index].Seed))
                .Spin(100, new(0, CipherProtocolDefinition.PreviousMathModelId, null), SpinId).State.Bonus is not null)
                return index;
        throw new InvalidOperationException("The qualified native book has no earned-bonus cycle.");
    }

    private sealed class SelectEntry(int index) : IGameRandomSource
    {
        public int Calls { get; private set; }
        public int Next(int maximumExclusive)
        {
            Assert.Equal(CipherProtocolRoundBook.TotalWeight, maximumExclusive);
            Assert.Equal(1, ++Calls);
            return CipherProtocolRoundBook.Entries.Take(index).Sum(entry => entry.Weight);
        }
    }

    private sealed class ForbiddenRandom : IGameRandomSource
    {
        public int Next(int maximumExclusive) => throw new Xunit.Sdk.XunitException("Bonus recovery cannot select another native cycle.");
    }

    private sealed class CapturedDraws(ImmutableArray<CipherProtocolDraw> draws) : IGameRandomSource
    {
        private int index;
        public int Next(int maximumExclusive)
        {
            var draw = draws[index++];
            Assert.Equal(draw.MaximumExclusive, maximumExclusive);
            return draw.Value;
        }
    }

    private sealed record ArchivedRound(CipherProtocolState Before, CipherProtocolSpinOutcome Outcome);
}
