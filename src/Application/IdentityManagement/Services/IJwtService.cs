namespace Application.IdentityManagement.Services;

using Domain.IdentityManagement;

public interface IJwtService
{
    /// <summary>Claim ("true") of an access token whose account must still change its provisional password.</summary>
    const string ClaimMotDePasseAChanger = "mdp_a_changer";

    /// <summary>
    /// Claim (integer) of an access token: the account's password version when it was issued. A token older
    /// than the current version (password changed or reset since) is refused.
    /// </summary>
    const string ClaimVersionMotDePasse = "mdp_v";

    string GenerateAccessToken(Utilisateur utilisateur);
}
