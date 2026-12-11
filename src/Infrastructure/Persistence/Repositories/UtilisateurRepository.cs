namespace Infrastructure.Persistence.Repositories;

using Domain.IdentityManagement;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Npgsql;

internal sealed class UtilisateurRepository : IUtilisateurRepository
{
    private readonly TontineDbContext _dbContext;

    public UtilisateurRepository(TontineDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<Utilisateur?> GetByIdAsync(UtilisateurId id, CancellationToken cancellationToken = default)
    {
        return await _dbContext.Utilisateurs
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
    }

    public async Task<Utilisateur?> GetByTelephoneAsync(string telephone, CancellationToken cancellationToken = default)
    {
        var telephoneId = TelephoneId.From(telephone);
        return await _dbContext.Utilisateurs
            .FirstOrDefaultAsync(u => u.Telephone == telephoneId, cancellationToken);
    }

    public async Task<bool> ExistsByTelephoneAsync(string telephone, CancellationToken cancellationToken = default)
    {
        var telephoneId = TelephoneId.From(telephone);
        return await _dbContext.Utilisateurs
            .AnyAsync(u => u.Telephone == telephoneId, cancellationToken);
    }

    public async Task AddAsync(Utilisateur utilisateur, CancellationToken cancellationToken = default)
    {
        await _dbContext.Utilisateurs.AddAsync(utilisateur, cancellationToken);
    }

    public async Task<bool> AjouterSiTelephoneLibreAsync(Utilisateur utilisateur, CancellationToken cancellationToken = default)
    {
        await _dbContext.Utilisateurs.AddAsync(utilisateur, cancellationToken);
        try
        {
            await _dbContext.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            _dbContext.Entry(utilisateur).State = EntityState.Detached;
            return false;
        }
    }

    public async Task<(IReadOnlyList<Utilisateur> Utilisateurs, int Total)> RechercherAsync(
        string? recherche, int page, int taille, CancellationToken cancellationToken = default)
    {
        var requete = _dbContext.Utilisateurs.AsNoTracking();
        var texte = recherche?.Trim();
        if (!string.IsNullOrEmpty(texte))
        {
            // LIKE wildcards typed by the admin are searched as plain characters.
            var motif = "%" + texte.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            var motifTelephone = MotifTelephone(texte);
            requete = requete.Where(u =>
                EF.Functions.ILike(u.Nom, motif, "\\")
                || (motifTelephone != null && EF.Functions.Like((string)(object)u.Telephone, motifTelephone)));
        }

        var total = await requete.CountAsync(cancellationToken);
        var utilisateurs = await requete
            .OrderBy(u => u.Nom).ThenBy(u => u.Id)
            .Skip((page - 1) * taille)
            .Take(taille)
            .ToListAsync(cancellationToken);
        return (utilisateurs, total);
    }

    /// <summary>
    /// Phone pattern of a search, or null: its digits without a leading country code 237, only when at least 4
    /// remain (fewer would match almost every number, and a name with a digit would hit phones).
    /// </summary>
    internal static string? MotifTelephone(string recherche)
    {
        var chiffres = new string(recherche.Where(char.IsAsciiDigit).ToArray());
        if (chiffres.StartsWith("237", StringComparison.Ordinal))
            chiffres = chiffres[3..];
        return chiffres.Length >= 4 ? "%" + chiffres + "%" : null;
    }

    public Task<int> CompterAdminsActifsAsync(CancellationToken cancellationToken = default) =>
        _dbContext.Utilisateurs.CountAsync(u => u.Role == RoleUtilisateur.Admin && u.EstActif, cancellationToken);

    public Task UpdateAsync(Utilisateur utilisateur, CancellationToken cancellationToken = default)
    {
        _dbContext.Utilisateurs.Update(utilisateur);
        return Task.CompletedTask;
    }
}
