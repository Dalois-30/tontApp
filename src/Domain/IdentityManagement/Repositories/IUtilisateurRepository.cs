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
}
