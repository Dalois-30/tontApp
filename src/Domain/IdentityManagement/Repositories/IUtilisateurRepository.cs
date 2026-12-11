namespace Domain.IdentityManagement.Repositories;

using Domain.IdentityManagement.ValueObjects;

public interface IUtilisateurRepository
{
    Task<Utilisateur?> GetByIdAsync(UtilisateurId id, CancellationToken cancellationToken = default);
    Task<Utilisateur?> GetByTelephoneAsync(string telephone, CancellationToken cancellationToken = default);
    Task<bool> ExistsByTelephoneAsync(string telephone, CancellationToken cancellationToken = default);
    Task AddAsync(Utilisateur utilisateur, CancellationToken cancellationToken = default);

    /// <summary>
    /// Adds and saves the account; false (nothing saved) when its phone number was taken meanwhile
    /// (unique index), so that a concurrent creation is a conflict, not a failure.
    /// </summary>
    Task<bool> AjouterSiTelephoneLibreAsync(Utilisateur utilisateur, CancellationToken cancellationToken = default);
    Task UpdateAsync(Utilisateur utilisateur, CancellationToken cancellationToken = default);

    /// <summary>
    /// One page of the accounts, by name then id; <paramref name="recherche"/> (optional) matches part of the
    /// name (case ignored) or, when it holds at least 4 digits besides a leading 237, part of the phone number.
    /// Also returns the total number of matching accounts.
    /// </summary>
    Task<(IReadOnlyList<Utilisateur> Utilisateurs, int Total)> RechercherAsync(
        string? recherche, int page, int taille, CancellationToken cancellationToken = default);

    /// <summary>Number of active accounts with the Admin role.</summary>
    Task<int> CompterAdminsActifsAsync(CancellationToken cancellationToken = default);
}
