namespace Infrastructure.Auth;

using System.Globalization;
using Application.IdentityManagement.Services;
using Domain.IdentityManagement.ValueObjects;
using Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using StackExchange.Redis;

/// <summary>
/// Session state cached in Redis (<c>session:etat:{id}</c> = "version|actif", short TTL), read from PostgreSQL
/// when the key is missing or Redis does not answer: the request is then served all the same. A change writes
/// its new state over the key; a reader only fills a missing key.
/// </summary>
public sealed class EtatSessionService : IEtatSessionService
{
    /// <summary>Lifetime of a cached state: bounds how long a missed invalidation could last.</summary>
    public static readonly TimeSpan DureeCache = TimeSpan.FromMinutes(10);

    private const string Prefix = "session:etat:";

    private readonly IConnectionMultiplexer _redis;
    private readonly TontineDbContext _db;
    private readonly ILogger<EtatSessionService> _logger;

    public EtatSessionService(IConnectionMultiplexer redis, TontineDbContext db, ILogger<EtatSessionService> logger)
    {
        _redis = redis;
        _db = db;
        _logger = logger;
    }

    public static string Cle(Guid utilisateurId) => Prefix + utilisateurId;

    public async Task<EtatSession?> ObtenirAsync(Guid utilisateurId, CancellationToken cancellationToken = default)
    {
        var redisRepond = true;
        try
        {
            var valeur = await _redis.GetDatabase().StringGetAsync(Cle(utilisateurId));
            if (valeur.HasValue && Lire(valeur.ToString()) is { } enCache)
                return enCache;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            redisRepond = false;
            _logger.LogWarning(ex, "Session state of user {UserId} not read from Redis: database used", utilisateurId);
        }

        var id = UtilisateurId.From(utilisateurId);
        var etat = await _db.Utilisateurs.AsNoTracking()
            .Where(u => u.Id == id)
            .Select(u => new EtatSession(u.VersionMotDePasse, u.EstActif))
            .FirstOrDefaultAsync(cancellationToken);

        if (etat is not null && redisRepond)
        {
            try
            {
                // Only if absent: a state written meanwhile by a change (ActualiserAsync) is newer than this read.
                await _redis.GetDatabase().StringSetAsync(Cle(utilisateurId), Ecrire(etat), DureeCache, When.NotExists);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Session state of user {UserId} not cached", utilisateurId);
            }
        }

        return etat;
    }

    public async Task ActualiserAsync(Guid utilisateurId, EtatSession etat, CancellationToken cancellationToken = default)
    {
        try
        {
            await _redis.GetDatabase().StringSetAsync(Cle(utilisateurId), Ecrire(etat), DureeCache);
        }
        catch (Exception ex)
        {
            // The key may still hold the older state: try to drop it so that the next read goes to the database.
            _logger.LogWarning(ex,
                "Cached session state of user {UserId} not updated: old sessions may last up to {Duree}",
                utilisateurId, DureeCache);
            try { await _redis.GetDatabase().KeyDeleteAsync(Cle(utilisateurId)); }
            catch (Exception) { /* already logged */ }
        }
    }

    public static string Ecrire(EtatSession etat) =>
        string.Create(CultureInfo.InvariantCulture, $"{etat.VersionMotDePasse}|{(etat.EstActif ? 1 : 0)}");

    internal static EtatSession? Lire(string valeur)
    {
        var parties = valeur.Split('|');
        return parties.Length == 2
            && int.TryParse(parties[0], NumberStyles.None, CultureInfo.InvariantCulture, out var version)
            && parties[1] is "0" or "1"
            ? new EtatSession(version, parties[1] == "1")
            : null;
    }
}
