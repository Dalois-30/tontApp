namespace Application.IdentityManagement.Commands.ReinitialiserMotDePasse;

using Application.Common;

/// <summary>
/// An administrator gives an account a new provisional password: the one typed (<paramref name="MotDePasse"/>),
/// or one generated when empty. Returns the provisional password, to show once to the administrator.
/// <paramref name="AdminId"/> is the acting administrator (for the logs).
/// </summary>
public sealed record ReinitialiserMotDePasseCommand(
    Guid UtilisateurId,
    string? MotDePasse,
    Guid? AdminId = null) : ICommand<string>
{
    /// <summary>Never prints the password (logs, exceptions).</summary>
    public override string ToString() =>
        $"ReinitialiserMotDePasseCommand {{ UtilisateurId = {UtilisateurId}, AdminId = {AdminId} }}";
}
