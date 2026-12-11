namespace Application.IdentityManagement.Commands;

using Application.IdentityManagement.Services;
using Domain.IdentityManagement;
using Microsoft.Extensions.Logging;

/// <summary>
/// After a change already saved (password, reset, role, activation): writes the account's new session state
/// into the cache, so that the access tokens are checked against it, and, when <paramref name="revoquer"/>,
/// revokes the refresh tokens. Runs without the request's cancellation (the change is done, a client abort must
/// not leave it half applied); a failure is logged, the change stays done.
/// </summary>
internal static class SessionsTerminees
{
    public static async Task TerminerAsync(
        Utilisateur utilisateur,
        IEtatSessionService etatSession,
        IRefreshTokenService refreshTokenService,
        ILogger logger,
        bool revoquer = true)
    {
        var id = utilisateur.Id.Value;
        await etatSession.ActualiserAsync(id, new EtatSession(utilisateur.VersionMotDePasse, utilisateur.EstActif), CancellationToken.None);
        if (!revoquer)
            return;
        try
        {
            await refreshTokenService.RevokeAsync(id, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Refresh tokens of user {UserId} not revoked", id);
        }
    }
}
