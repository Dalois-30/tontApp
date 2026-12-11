namespace Application.IdentityManagement.Services;

/// <summary>What decides whether an account's access tokens are still accepted.</summary>
public sealed record EtatSession(int VersionMotDePasse, bool EstActif);

/// <summary>
/// Current session state of an account (password version, active), read on every authenticated API call:
/// from a cache, with the database as fallback when the cache misses or does not answer.
/// </summary>
public interface IEtatSessionService
{
    /// <summary>The account's current state; null when the account does not exist.</summary>
    Task<EtatSession?> ObtenirAsync(Guid utilisateurId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Writes the account's new state into the cache once the change (password, reset, role, activation) is
    /// saved, so that no reader can leave the older state cached. Never throws: a cache failure is logged.
    /// </summary>
    Task ActualiserAsync(Guid utilisateurId, EtatSession etat, CancellationToken cancellationToken = default);
}
