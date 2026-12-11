namespace Infrastructure.Auth;

using Application.IdentityManagement.Commands.CreerCompte;
using Application.IdentityManagement.Services;
using Domain.IdentityManagement;
using Domain.IdentityManagement.ValueObjects;
using Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

/// <summary>Result of a bootstrap run, for the logs and the tests.</summary>
public enum ResultatAmorcage
{
    /// <summary>Amorcage:AdminTelephone/AdminNom/AdminMotDePasse not all set: nothing done.</summary>
    ConfigurationAbsente,
    /// <summary>The settings break the account rules (phone, name, password): nothing done.</summary>
    ConfigurationInvalide,
    /// <summary>An active administrator already exists: nothing done.</summary>
    AdminExistant,
    /// <summary>
    /// The phone number had an account that was not an active Admin: promoted Admin, activated, no forced
    /// password change, password unchanged.
    /// </summary>
    ComptePromu,
    /// <summary>The administrator was created (no forced password change).</summary>
    AdminCree,
}

/// <summary>
/// Creates the first administrator from the configuration (<c>Amorcage__AdminTelephone</c>,
/// <c>Amorcage__AdminNom</c>, <c>Amorcage__AdminMotDePasse</c>) when there is none: no account is
/// hard-coded, nothing is written by hand in the database. Idempotent: once an Admin exists, it does nothing.
/// </summary>
public sealed class AmorcageAdmin
{
    public const string Section = "Amorcage";

    private readonly TontineDbContext _db;
    private readonly IPasswordHasher _passwordHasher;
    private readonly IConfiguration _configuration;
    private readonly ILogger<AmorcageAdmin> _logger;
    private readonly IEtatSessionService? _etatSession;

    public AmorcageAdmin(
        TontineDbContext db,
        IPasswordHasher passwordHasher,
        IConfiguration configuration,
        ILogger<AmorcageAdmin> logger,
        IEtatSessionService? etatSession = null)
    {
        _etatSession = etatSession;
        _db = db;
        _passwordHasher = passwordHasher;
        _configuration = configuration;
        _logger = logger;
    }

    public async Task<ResultatAmorcage> ExecuterAsync(CancellationToken cancellationToken = default)
    {
        if (!string.IsNullOrEmpty(_configuration["ADMIN_PHONE"]) || !string.IsNullOrEmpty(_configuration["ADMIN_PASSWORD"]))
        {
            _logger.LogWarning(
                "ADMIN_PHONE/ADMIN_PASSWORD are no longer read: use Amorcage__AdminTelephone, Amorcage__AdminNom "
                + "and Amorcage__AdminMotDePasse to bootstrap the first administrator");
        }

        var section = _configuration.GetSection(Section);
        var telephone = section["AdminTelephone"]?.Trim();
        var nom = section["AdminNom"]?.Trim();
        var motDePasse = section["AdminMotDePasse"];

        if (string.IsNullOrEmpty(telephone) || string.IsNullOrEmpty(nom) || string.IsNullOrEmpty(motDePasse))
            return ResultatAmorcage.ConfigurationAbsente;

        var utilisateurs = _db.Set<Utilisateur>();
        if (await utilisateurs.AnyAsync(u => u.Role == RoleUtilisateur.Admin && u.EstActif, cancellationToken))
            return ResultatAmorcage.AdminExistant;

        // Same rules as an account created by the administration (the password is never logged).
        var validation = new CreerCompteCommandValidator().Validate(
            new CreerCompteCommand(telephone, nom, motDePasse, nameof(RoleUtilisateur.Admin)));
        if (!validation.IsValid)
        {
            _logger.LogError(
                "Admin bootstrap skipped, invalid Amorcage settings: {Erreurs}",
                string.Join(" ", validation.Errors.Select(e => e.ErrorMessage)));
            return ResultatAmorcage.ConfigurationInvalide;
        }

        var telephoneId = TelephoneId.Create(telephone);
        var existant = await utilisateurs.FirstOrDefaultAsync(u => u.Telephone == telephoneId, cancellationToken);
        if (existant is not null)
        {
            existant.PromouvoirAdministrateurAmorce();
            await _db.SaveChangesAsync(cancellationToken);
            // It may have been deactivated: its cached session state must not outlive the promotion.
            if (_etatSession is not null)
                await _etatSession.ActualiserAsync(
                    existant.Id.Value, new EtatSession(existant.VersionMotDePasse, existant.EstActif), CancellationToken.None);
            _logger.LogInformation("Admin bootstrap: existing account {UserId} promoted Admin", existant.Id.Value);
            return ResultatAmorcage.ComptePromu;
        }

        var admin = Utilisateur.Create(telephoneId.Value, nom, _passwordHasher.Hash(motDePasse), RoleUtilisateur.Admin);
        utilisateurs.Add(admin);
        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Another instance created it at the same time (unique phone number).
            _db.Entry(admin).State = EntityState.Detached;
            _logger.LogWarning("Admin bootstrap: the account was created concurrently by another instance");
            return ResultatAmorcage.AdminExistant;
        }

        _logger.LogInformation("Admin bootstrap: administrator {UserId} created", admin.Id.Value);
        return ResultatAmorcage.AdminCree;
    }
}

/// <summary>Runs <see cref="AmorcageAdmin"/> once at startup (after the migrations applied by Program).</summary>
internal sealed class AmorcageAdminHostedService : IHostedService
{
    private readonly IServiceScopeFactory _scopeFactory;

    public AmorcageAdminHostedService(IServiceScopeFactory scopeFactory)
    {
        _scopeFactory = scopeFactory;
    }

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        using var scope = _scopeFactory.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AmorcageAdmin>().ExecuterAsync(cancellationToken);
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
