namespace Application.IdentityManagement.Commands.ChangerMotDePasse;

using Application.Common;

/// <summary>The signed-in user replaces their password, giving the current one.</summary>
public sealed record ChangerMotDePasseCommand(
    Guid UtilisateurId,
    string Ancien,
    string Nouveau) : ICommand
{
    /// <summary>Never prints the passwords (logs, exceptions).</summary>
    public override string ToString() => $"ChangerMotDePasseCommand {{ UtilisateurId = {UtilisateurId} }}";
}
