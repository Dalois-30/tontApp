namespace Application.IdentityManagement.Commands.CreerCompte;

using Application.Common;

/// <summary>
/// An administrator creates an account (no OTP): active at once, with a provisional password that its
/// owner must replace at the first login. <paramref name="Role"/> defaults to Membre;
/// <paramref name="CreeParId"/> is the creating administrator (for the logs).
/// </summary>
public sealed record CreerCompteCommand(
    string Telephone,
    string Nom,
    string MotDePasse,
    string? Role,
    Guid? CreeParId = null) : ICommand<Guid>
{
    /// <summary>Never prints the password (logs, exceptions).</summary>
    public override string ToString() => $"CreerCompteCommand {{ Telephone = {Telephone}, Nom = {Nom}, Role = {Role}, CreeParId = {CreeParId} }}";
}
