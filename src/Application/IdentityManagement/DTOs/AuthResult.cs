namespace Application.IdentityManagement.DTOs;

/// <param name="DoitChangerMotDePasse">
/// True when the account still has its provisional password: the client must open the password change
/// screen, every other API call is refused (403 MOT_DE_PASSE_A_CHANGER).
/// </param>
public sealed record AuthResult(
    Guid UtilisateurId,
    string AccessToken,
    string RefreshToken,
    DateTime ExpiresAt,
    bool DoitChangerMotDePasse = false);
