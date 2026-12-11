namespace Api.Middleware;

using Application.IdentityManagement.Services;

/// <summary>
/// While an account still has its provisional password (claim <c>mdp_a_changer</c> of the access token),
/// every API call is refused with 403 <c>MOT_DE_PASSE_A_CHANGER</c>, except changing the password, logging
/// out and refreshing the session.
/// </summary>
public sealed class MotDePasseAChangerMiddleware
{
    public const string Code = "MOT_DE_PASSE_A_CHANGER";
    public const string Message = "Vous devez d'abord choisir votre mot de passe.";

    /// <summary>Calls still allowed with a provisional password.</summary>
    private static readonly string[] Autorises =
    [
        "/api/v1/auth/mot-de-passe",
        "/api/v1/auth/logout",
        "/api/v1/auth/refresh",
        "/api/v1/auth/login",
    ];

    private readonly RequestDelegate _next;

    public MotDePasseAChangerMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        if (context.User.Identity?.IsAuthenticated == true
            && context.User.FindFirst(IJwtService.ClaimMotDePasseAChanger)?.Value == "true"
            && !EstAutorise(context.Request.Path))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = Message, code = Code });
            return;
        }

        await _next(context);
    }

    internal static bool EstAutorise(PathString chemin) =>
        Autorises.Any(a => chemin.Equals(a, StringComparison.OrdinalIgnoreCase)
            || chemin.Value?.TrimEnd('/').Equals(a, StringComparison.OrdinalIgnoreCase) == true);
}
