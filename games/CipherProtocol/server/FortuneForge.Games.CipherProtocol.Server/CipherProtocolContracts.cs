using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FortuneForge.Games.Abstractions.Wallet;

namespace FortuneForge.Games.CipherProtocol.Server;

public sealed record CipherProtocolSpinRequest(string OperationId, long WagerCents);
public sealed record CipherProtocolPendingOperation(string OperationId, long WagerCents, string Status);
public sealed record CipherProtocolStateResponse(string GameId, string MathModelId, bool Enabled,
    IReadOnlyList<long> AllowedWagersCents, long SelectedWagerCents, long BalanceCents,
    CipherProtocolState State, CipherProtocolPendingOperation? PendingOperation)
{
    public CipherProtocolRuleSummary Rules => CipherProtocolRuleSummary.Current;
}
public sealed record CipherProtocolPaytableRow(string Symbol, decimal Three, decimal Four, decimal Five);
public sealed record CipherProtocolRuleSummary(IReadOnlyList<CipherProtocolPaytableRow> Paytable,
    long MaxWinMultiplier, IReadOnlyList<int> BonusStartSpins, int MaxBonusSpins, int ChargeSteps)
{
    public static CipherProtocolRuleSummary Current { get; } = new(
        CipherProtocolDefinition.PayingSymbols.Select(symbol => new CipherProtocolPaytableRow(symbol,
            CipherProtocolDefinition.Rate(symbol, 3), CipherProtocolDefinition.Rate(symbol, 4), CipherProtocolDefinition.Rate(symbol, 5))).ToArray(),
        CipherProtocolDefinition.BonusWinCapMultiplier,
        Enumerable.Range(3, 3).Select(CipherProtocolDefinition.InitialBonusSpins).ToArray(),
        CipherProtocolDefinition.MaximumBonusSpins, CipherProtocolDefinition.MaximumGadgetCharge);
}
public sealed record CipherProtocolSpinResponse(string OperationId, string GameId, string MathModelId,
    long BalanceCents, CipherProtocolSpinOutcome Outcome, CipherProtocolState State,
    GameWalletSettlementReceipt Wallet);

public sealed class CipherProtocolPaidOptions
{
    // A release must explicitly enable new wagers after independent math verification.
    public bool AllowNewPaidRounds { get; set; }
}

public static class CipherProtocolRoutes
{
    public const string Prefix = "/api/games/cipher-protocol";
    public const string StatePath = Prefix + "/state";
    public const string SpinPath = Prefix + "/spins";
}

public static class CipherProtocolPaidContract
{
    public const string GameId = CipherProtocolDefinition.GameId;
    public const string MathModelId = CipherProtocolDefinition.MathModelId;
    public const string Route = CipherProtocolRoutes.Prefix;
    public static IReadOnlyList<long> AllowedWagersCents => CipherProtocolDefinition.WagersCents;
    public static JsonSerializerOptions Json { get; } = new(JsonSerializerDefaults.Web);

    public static string Hash<T>(T value) => HashText(JsonSerializer.Serialize(value, Json));
    public static string HashText(string value) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    public static void Validate(CipherProtocolSpinRequest request)
    {
        if (!Guid.TryParseExact(request.OperationId, "N", out var id) || id == Guid.Empty)
            throw new CipherProtocolRequestException("invalid_operation", "Use a new 32-character operation ID for each spin.");
        if (!AllowedWagersCents.Contains(request.WagerCents))
            throw new CipherProtocolRequestException("invalid_wager", "Select one of the allowed wagers.");
    }
}

public sealed class CipherProtocolRequestException(string code, string message, int statusCode = 400,
    CipherProtocolPendingOperation? pending = null) : Exception(message)
{
    public string Code { get; } = code;
    public int StatusCode { get; } = statusCode;
    public CipherProtocolPendingOperation? PendingOperation { get; } = pending;
}
