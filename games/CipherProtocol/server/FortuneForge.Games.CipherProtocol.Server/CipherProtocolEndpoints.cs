using FortuneForge.Games.Abstractions.Wallet;
using FortuneForge.Games.Hosting;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace FortuneForge.Games.CipherProtocol.Server;

public static class CipherProtocolEndpoints
{
    public static IEndpointRouteBuilder MapCipherProtocolPaidRounds(this IEndpointRouteBuilder endpoints,
        Func<HttpContext, string?> resolveAccount)
    {
        endpoints.MapGet(CipherProtocolRoutes.StatePath, async (HttpContext context,
            CipherProtocolRoundService service, CancellationToken token) =>
        {
            try
            {
                var account = Account(context, resolveAccount, requireExpected: false);
                return Results.Ok(await service.ReadStateAsync(account, token));
            }
            catch (CipherProtocolRequestException error) { return Error(error); }
            catch (GameWalletUnavailableException) { return Unavailable(null); }
            catch (Exception error) when (error is IOException or Grpc.Core.RpcException or System.Text.Json.JsonException)
            { return Unavailable(null); }
        });
        endpoints.MapPost(CipherProtocolRoutes.SpinPath, async (HttpContext context,
            CipherProtocolSpinRequest request, CipherProtocolRoundService service, CancellationToken token) =>
        {
            try
            {
                if (context.Request.Headers["Sec-Fetch-Site"] == "cross-site")
                    throw new CipherProtocolRequestException("cross_site_request", "Cross-site spin requests are not accepted.", 403);
                var account = Account(context, resolveAccount, requireExpected: true);
                if (context.Request.Headers["Idempotency-Key"].Count != 1 ||
                    context.Request.Headers["Idempotency-Key"][0] != request.OperationId)
                    throw new CipherProtocolRequestException("invalid_operation", "The idempotency header must match the spin operation.");
                return Results.Ok(await service.SpinAsync(account, request, token));
            }
            catch (CipherProtocolRequestException error) { return Error(error, request.OperationId); }
            catch (GameWalletUnavailableException) { return Unavailable(request.OperationId); }
            catch (Exception error) when (error is IOException or Grpc.Core.RpcException or System.Text.Json.JsonException)
            { return Unavailable(request.OperationId); }
        });
        return endpoints;
    }

    private static string Account(HttpContext context, Func<HttpContext, string?> resolveAccount, bool requireExpected)
    {
        var account = resolveAccount(context);
        if (string.IsNullOrWhiteSpace(account)) throw new CipherProtocolRequestException("authentication_required", "Sign in to play.", 401);
        var header = context.Request.Headers[GameWorkerAuthentication.ExpectedAccountHeader];
        if (requireExpected && header.Count != 1 || header.Count > 0 && (header.Count != 1 || header[0] != account))
            throw new CipherProtocolRequestException("account_changed", "The signed-in account changed. Reload before continuing.", 409);
        return account;
    }
    private static IResult Error(CipherProtocolRequestException error, string? operationId = null) =>
        Results.Json(new { code = error.Code, message = error.Message, operationId, pendingOperation = error.PendingOperation }, statusCode: error.StatusCode);
    private static IResult Unavailable(string? operationId) => Results.Json(new
    {
        code = "settlement_pending", message = "Settlement could not be confirmed. Retry the original spin operation.", operationId
    }, statusCode: 503);
}
