namespace Application.IdentityManagement.Services;

using Domain.IdentityManagement;

public interface IJwtService
{
    /// <summary>Claim ("true") of an access token whose account must still change its provisional password.</summary>
    const string ClaimMotDePasseAChanger = "mdp_a_changer";

    string GenerateAccessToken(Utilisateur utilisateur);
}
