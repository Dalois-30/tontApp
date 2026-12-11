namespace ApiTests;

using System.Net;
using System.Net.Http.Headers;
using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Application.IdentityManagement.Services;
using Domain.IdentityManagement;
using Domain.IdentityManagement.ValueObjects;
using FluentAssertions;
using Infrastructure.Auth;
using Infrastructure.Persistence;
using MediatR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;

/// <summary>
/// Accounts created by the administrator (no OTP), the provisional password to change at the first login,
/// the password change from the profile, and the bootstrap of the first administrator from the configuration.
/// </summary>
[Collection(ApiCollection.Nom)]
public sealed class ComptesCreesParAdminTests(ApiFactory api)
{
    private const string Provisoire = "Provisoire2026";
    private const string Nouveau = "Lumiere2026";

    private static string Telephone() => "+2376" + Random.Shared.Next(10_000_000, 99_999_999);

    private static Task<HttpResponseMessage> Creer(Acteur admin, string telephone, string motDePasse = Provisoire, string? role = null) =>
        admin.Post("/api/v1/admin/utilisateurs", new { telephone, nom = "Esther Mbassi", motDePasse, role });

    private Task<HttpResponseMessage> Login(string telephone, string motDePasse) =>
        api.CreateClient().PostAsJsonAsync("/api/v1/auth/login", new { telephone, motDePasse });

    private async Task<JsonNode> LoginOk(string telephone, string motDePasse)
    {
        var r = await Login(telephone, motDePasse);
        var corps = await r.Content.ReadAsStringAsync();
        r.StatusCode.Should().Be(HttpStatusCode.OK, corps);
        return JsonNode.Parse(corps)!;
    }

    private HttpClient Client(string accessToken)
    {
        var c = api.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return c;
    }

    private static Task<HttpResponseMessage> Changer(HttpClient c, string ancien, string nouveau) =>
        c.PutAsJsonAsync("/api/v1/auth/mot-de-passe", new { ancien, nouveau });

    /// <summary>A member created by the admin, with their provisional password.</summary>
    private async Task<string> MembreCreeAsync()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);
        var tel = Telephone();
        var r = await Creer(admin, tel);
        r.StatusCode.Should().Be(HttpStatusCode.Created, await r.Content.ReadAsStringAsync());
        return tel;
    }

    // ── Creation ────────────────────────────────────────────────────

    [Fact]
    public async Task Admin_CreeUnCompte_ActifToutDeSuite_AvecLeRoleDemande()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);
        var tel = Telephone();

        var r = await Creer(admin, tel, role: "Gestionnaire");

        r.StatusCode.Should().Be(HttpStatusCode.Created);
        var id = (Guid)JsonNode.Parse(await r.Content.ReadAsStringAsync())!["id"]!;
        var login = await LoginOk(tel, Provisoire);
        ((Guid)login["utilisateurId"]!).Should().Be(id);
        ((bool)login["doitChangerMotDePasse"]!).Should().BeTrue();

        using var scope = api.Services.CreateScope();
        var u = await scope.ServiceProvider.GetRequiredService<TontineDbContext>().Utilisateurs.AsNoTracking()
            .SingleAsync(x => x.Id == UtilisateurId.From(id));
        u.Role.Should().Be(RoleUtilisateur.Gestionnaire);
        u.EstActif.Should().BeTrue();
        u.DoitChangerMotDePasse.Should().BeTrue();
    }

    [Fact]
    public async Task TelephoneDejaPris_409_RienNestModifie()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);
        var tel = Telephone();
        (await Creer(admin, tel)).StatusCode.Should().Be(HttpStatusCode.Created);

        var r = await admin.Post("/api/v1/admin/utilisateurs", new { telephone = tel, nom = "Autre Nom", motDePasse = "Autre2026x", role = "Admin" });

        r.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await Login(tel, "Autre2026x")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        await LoginOk(tel, Provisoire);
        using var scope = api.Services.CreateScope();
        var u = await scope.ServiceProvider.GetRequiredService<TontineDbContext>().Utilisateurs.AsNoTracking()
            .SingleAsync(x => x.Telephone == TelephoneId.From(tel));
        u.Nom.Should().Be("Esther Mbassi");
        u.Role.Should().Be(RoleUtilisateur.Membre);
    }

    [Theory]
    [InlineData(RoleUtilisateur.Membre)]
    [InlineData(RoleUtilisateur.Gestionnaire)]
    public async Task NonAdmin_403(RoleUtilisateur role)
    {
        var qui = await api.CompteAsync("Pas Admin", role);

        (await Creer(qui, Telephone())).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData("abc", null, "au moins 8 caractères")]
    [InlineData(Provisoire, "Chef", "Rôle inconnu")]
    public async Task MotDePasseFaibleOuRoleInconnu_400_EnFrancais(string motDePasse, string? role, string message)
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);

        var r = await Creer(admin, Telephone(), motDePasse, role);

        r.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await r.Content.ReadAsStringAsync()).Should().Contain(message);
    }

    // ── First login: forced change ──────────────────────────────────

    [Fact]
    public async Task PremiereConnexion_ToutEstRefuse_SaufLeChangement_PuisLeNouveauMotDePasseSeul_Marche()
    {
        var tel = await MembreCreeAsync();
        var login = await LoginOk(tel, Provisoire);
        var c = Client((string)login["accessToken"]!);

        var refuse = await c.GetAsync("/api/v1/tontines/mes-tontines");
        refuse.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await refuse.Content.ReadAsStringAsync()).Should().Contain("MOT_DE_PASSE_A_CHANGER");

        // The session can still be refreshed while the password is provisional (flag kept).
        var refresh = await api.CreateClient().PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = (string)login["refreshToken"]! });
        refresh.StatusCode.Should().Be(HttpStatusCode.OK);
        var rafraichi = JsonNode.Parse(await refresh.Content.ReadAsStringAsync())!;
        ((bool)rafraichi["doitChangerMotDePasse"]!).Should().BeTrue();

        (await Changer(c, Provisoire, Nouveau)).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await Login(tel, Provisoire)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        var apres = await LoginOk(tel, Nouveau);
        ((bool)apres["doitChangerMotDePasse"]!).Should().BeFalse();
        (await Client((string)apres["accessToken"]!).GetAsync("/api/v1/tontines/mes-tontines")).StatusCode.Should().Be(HttpStatusCode.OK);

        // The sessions opened before the change are revoked.
        (await api.CreateClient().PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = (string)rafraichi["refreshToken"]! }))
            .StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task JetonEmis_PorteLeDrapeauTantQueLeMotDePasseEstProvisoire()
    {
        var tel = await MembreCreeAsync();
        static string? Claim(JsonNode login) =>
            new JwtSecurityTokenHandler().ReadJwtToken((string)login["accessToken"]!)
                .Claims.FirstOrDefault(c => c.Type == "mdp_a_changer")?.Value;

        var provisoire = await LoginOk(tel, Provisoire);
        Claim(provisoire).Should().Be("true");

        await Changer(Client((string)provisoire["accessToken"]!), Provisoire, Nouveau);
        Claim(await LoginOk(tel, Nouveau)).Should().BeNull();
    }

    [Fact]
    public async Task PremiereConnexion_LaDeconnexionResteAutorisee()
    {
        var tel = await MembreCreeAsync();
        var c = Client((string)(await LoginOk(tel, Provisoire))["accessToken"]!);

        (await c.PostAsync("/api/v1/auth/logout", null)).StatusCode.Should().Be(HttpStatusCode.NoContent);
    }

    // ── Password change ─────────────────────────────────────────────

    [Theory]
    [InlineData("Faux2026xx", Nouveau, "Mot de passe actuel incorrect")]
    [InlineData(Provisoire, "abc", "au moins 8 caractères")]
    [InlineData(Provisoire, Provisoire, "différent")]
    public async Task ChangementRefuse_400_RienNeChange(string ancien, string nouveau, string message)
    {
        var tel = await MembreCreeAsync();
        var c = Client((string)(await LoginOk(tel, Provisoire))["accessToken"]!);

        var r = await Changer(c, ancien, nouveau);

        r.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await r.Content.ReadAsStringAsync()).Should().Contain(message);
        ((bool)(await LoginOk(tel, Provisoire))["doitChangerMotDePasse"]!).Should().BeTrue();
    }

    [Fact]
    public async Task DepuisLeProfil_UnSecondChangement_MemeResultat_SansEcranForce()
    {
        var tel = await MembreCreeAsync();
        await Changer(Client((string)(await LoginOk(tel, Provisoire))["accessToken"]!), Provisoire, Nouveau);
        var c = Client((string)(await LoginOk(tel, Nouveau))["accessToken"]!);

        (await Changer(c, Nouveau, "Troisieme2026")).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await Login(tel, Nouveau)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        ((bool)(await LoginOk(tel, "Troisieme2026"))["doitChangerMotDePasse"]!).Should().BeFalse();
    }

    [Fact]
    public async Task ChangementSansSession_401()
    {
        (await Changer(api.CreateClient(), Provisoire, Nouveau)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ── Bootstrap of the first administrator ────────────────────────

    private async Task<ResultatAmorcage> AmorcerAsync(
        DbContextOptions<TontineDbContext> options, Dictionary<string, string?> reglages)
    {
        await using var db = new TontineDbContext(options, Mock.Of<IMediator>());
        using var scope = api.Services.CreateScope();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();
        var config = new ConfigurationBuilder().AddInMemoryCollection(reglages).Build();
        return await new AmorcageAdmin(db, hasher, config, NullLogger<AmorcageAdmin>.Instance).ExecuterAsync();
    }

    private static Dictionary<string, string?> Reglages(string tel, string motDePasse = "Admin2026x") => new()
    {
        ["Amorcage:AdminTelephone"] = tel,
        ["Amorcage:AdminNom"] = "Admin PJLSV",
        ["Amorcage:AdminMotDePasse"] = motDePasse,
    };

    [Fact]
    public async Task Amorcage_DeuxDemarrages_UnSeulAdmin_SansChangementForce()
    {
        var options = await api.BaseViergeAsync();
        var tel = Telephone();

        var premier = await AmorcerAsync(options, Reglages(tel));
        var second = await AmorcerAsync(options, Reglages(tel));

        premier.Should().Be(ResultatAmorcage.AdminCree);
        second.Should().Be(ResultatAmorcage.AdminExistant);
        await using var db = new TontineDbContext(options, Mock.Of<IMediator>());
        var admins = await db.Utilisateurs.AsNoTracking().Where(u => u.Role == RoleUtilisateur.Admin).ToListAsync();
        admins.Should().ContainSingle();
        admins[0].Telephone.Value.Should().Be(tel);
        admins[0].DoitChangerMotDePasse.Should().BeFalse();
        using var scope = api.Services.CreateScope();
        scope.ServiceProvider.GetRequiredService<IPasswordHasher>().Verify("Admin2026x", admins[0].MotDePasseHash.Value).Should().BeTrue();
    }

    [Fact]
    public async Task Amorcage_ConfigurationAbsenteOuInvalide_RienNestCree()
    {
        var options = await api.BaseViergeAsync();

        (await AmorcerAsync(options, new() { ["Amorcage:AdminTelephone"] = Telephone() }))
            .Should().Be(ResultatAmorcage.ConfigurationAbsente);
        (await AmorcerAsync(options, Reglages(Telephone(), "faible")))
            .Should().Be(ResultatAmorcage.ConfigurationInvalide);

        await using var db = new TontineDbContext(options, Mock.Of<IMediator>());
        (await db.Utilisateurs.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task Amorcage_Promotion_EcritLEtatDeSessionFraisDansLeCache()
    {
        var options = await api.BaseViergeAsync();
        var tel = Telephone();
        var existant = Utilisateur.Create(tel, "Déjà Inscrit", "$hash-existant", RoleUtilisateur.Membre);
        existant.Desactiver();
        await using (var db = new TontineDbContext(options, Mock.Of<IMediator>()))
        {
            db.Utilisateurs.Add(existant);
            await db.SaveChangesAsync();
        }
        var redis = api.Services.GetRequiredService<StackExchange.Redis.IConnectionMultiplexer>().GetDatabase();
        var cle = EtatSessionService.Cle(existant.Id.Value);
        await redis.StringSetAsync(cle, "0|0"); // cached while it was deactivated

        await using var dbAmorcage = new TontineDbContext(options, Mock.Of<IMediator>());
        using var scope = api.Services.CreateScope();
        var resultat = await new AmorcageAdmin(dbAmorcage, scope.ServiceProvider.GetRequiredService<IPasswordHasher>(),
                new ConfigurationBuilder().AddInMemoryCollection(Reglages(tel)).Build(), NullLogger<AmorcageAdmin>.Instance,
                scope.ServiceProvider.GetRequiredService<IEtatSessionService>())
            .ExecuterAsync();

        resultat.Should().Be(ResultatAmorcage.ComptePromu);
        ((string?)await redis.StringGetAsync(cle)).Should().Be("0|1");
    }

    [Fact]
    public async Task Amorcage_TelephoneExistantNonAdmin_PromuAdminActif_SansChangementForce_MotDePasseInchange()
    {
        var options = await api.BaseViergeAsync();
        var tel = Telephone();
        await using (var db = new TontineDbContext(options, Mock.Of<IMediator>()))
        {
            var existant = Utilisateur.Create(tel, "Déjà Inscrit", "$hash-existant", RoleUtilisateur.Membre, doitChangerMotDePasse: true);
            existant.Desactiver();
            db.Utilisateurs.Add(existant);
            await db.SaveChangesAsync();
        }

        (await AmorcerAsync(options, Reglages(tel))).Should().Be(ResultatAmorcage.ComptePromu);

        await using var verif = new TontineDbContext(options, Mock.Of<IMediator>());
        var u = await verif.Utilisateurs.AsNoTracking().SingleAsync();
        u.Role.Should().Be(RoleUtilisateur.Admin);
        u.MotDePasseHash.Value.Should().Be("$hash-existant");
        u.Nom.Should().Be("Déjà Inscrit");
        u.EstActif.Should().BeTrue();
        u.DoitChangerMotDePasse.Should().BeFalse();
    }

    [Fact]
    public async Task Amorcage_UnAdminInactifNeComptePas()
    {
        var options = await api.BaseViergeAsync();
        await using (var db = new TontineDbContext(options, Mock.Of<IMediator>()))
        {
            var inactif = Utilisateur.Create(Telephone(), "Ancien Admin", "$hash", RoleUtilisateur.Admin);
            inactif.Desactiver();
            db.Utilisateurs.Add(inactif);
            await db.SaveChangesAsync();
        }

        (await AmorcerAsync(options, Reglages(Telephone()))).Should().Be(ResultatAmorcage.AdminCree);
    }

    [Fact]
    public async Task Amorcage_ServiceHeberge_DeuxDemarragesDeLApi_UnSeulAdmin()
    {
        var options = await api.BaseViergeAsync();
        var connexion = options.FindExtension<Npgsql.EntityFrameworkCore.PostgreSQL.Infrastructure.Internal.NpgsqlOptionsExtension>()!.ConnectionString!;
        var tel = Telephone();

        for (var demarrage = 0; demarrage < 2; demarrage++)
        {
            // The real host, on the empty database, with the bootstrap hosted service the factory strips.
            await using var hote = api.WithWebHostBuilder(b =>
            {
                b.ConfigureAppConfiguration(c => c.AddInMemoryCollection(Reglages(tel)));
                b.ConfigureServices(s =>
                {
                    s.ConfigureDbContext<TontineDbContext>(o => o.UseNpgsql(connexion));
                    s.AddHostedService<AmorcageAdminHostedService>();
                });
            });
            using var scope = hote.Services.CreateScope(); // starts the host
            scope.ServiceProvider.GetRequiredService<AmorcageAdmin>().Should().NotBeNull();
        }

        await using var verif = new TontineDbContext(options, Mock.Of<IMediator>());
        var admins = await verif.Utilisateurs.AsNoTracking().Where(u => u.Role == RoleUtilisateur.Admin).ToListAsync();
        admins.Should().ContainSingle().Which.Telephone.Value.Should().Be(tel);
    }
}
