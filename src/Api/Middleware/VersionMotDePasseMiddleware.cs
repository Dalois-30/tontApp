namespace Api.Middleware;

using System.Globalization;
using System.Security.Claims;
using Application.IdentityManagement.Services;
using Microsoft.AspNetCore.Authorization;

/// <summary>
/// Ends the sessions that must no longer run: an access token is refused (401) when its account no longer
/// exists (or its id cannot be read) or is deactivated, or when it was issued before the last password change,
/// reset or role change (claim
/// <c>mdp_v</c> lower than the account's current password version; a token without the claim counts as 0).
/// Only on endpoints that require authentication: a stale token sent along to the login or the refresh
/// (the mobile app sends it on every call) must not block reconnecting.
/// </summary>
public sealed class VersionMotDePasseMiddleware
{
    public const string Code = "SESSION_EXPIREE";
    public const string Message = "Votre session a expiré. Reconnectez-vous.";

    private readonly RequestDelegate _next;

    public VersionMotDePasseMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    public async Task InvokeAsync(HttpContext context, IEtatSessionService etatSession)
    {
        if (context.User.Identity?.IsAuthenticated == true && ExigeAuthentification(context.GetEndpoint()))
        {
            var sub = (context.User.FindFirst(ClaimTypes.NameIdentifier) ?? context.User.FindFirst("sub"))?.Value;
            // No account behind the token (unreadable id, unknown, deactivated) or an older session version.
            var etat = Guid.TryParse(sub, out var utilisateurId)
                ? await etatSession.ObtenirAsync(utilisateurId, context.RequestAborted)
                : null;
            if (etat is null || !etat.EstActif || VersionDuJeton(context.User) < etat.VersionMotDePasse)
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                await context.Response.WriteAsJsonAsync(new { error = Message, code = Code });
                return;
            }
        }

        await _next(context);
    }

    internal static bool ExigeAuthentification(Endpoint? endpoint) =>
        endpoint is not null
        && endpoint.Metadata.GetMetadata<IAuthorizeData>() is not null
        && endpoint.Metadata.GetMetadata<IAllowAnonymous>() is null;

    /// <summary>Password version carried by the token; 0 when absent (tokens issued before the claim).</summary>
    internal static int VersionDuJeton(ClaimsPrincipal user) =>
        int.TryParse(user.FindFirst(IJwtService.ClaimVersionMotDePasse)?.Value, NumberStyles.None,
            CultureInfo.InvariantCulture, out var v) ? v : 0;
}
