namespace ApiTests;

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Application.IdentityManagement.Services;
using Domain.IdentityManagement;
using Domain.IdentityManagement.ValueObjects;
using FluentAssertions;
using Infrastructure.Auth;
using Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using StackExchange.Redis;

/// <summary>
/// Account management by the administrator (list, reset, activation, last-admin guard) and the end of the old
/// sessions at every password change or reset (password version carried by the access token).
/// </summary>
[Collection(ApiCollection.Nom)]
public sealed class GestionDesComptesAdminTests(ApiFactory api)
{
    private const string Provisoire = "Provisoire2026";
    private const string Nouveau = "Lumiere2026";
    private const string Protege = "/api/v1/tontines/mes-tontines";

    private static string Telephone() => "+2376" + Random.Shared.Next(10_000_000, 99_999_999);

    private static string Url(Guid id, string action) => $"/api/v1/admin/utilisateurs/{id}/{action}";

    private Task<HttpResponseMessage> Login(string telephone, string motDePasse, HttpClient? client = null) =>
        (client ?? api.CreateClient()).PostAsJsonAsync("/api/v1/auth/login", new { telephone, motDePasse });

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

    /// <summary>A session of the account, as one device holds it.</summary>
    private async Task<HttpClient> SessionAsync(string telephone, string motDePasse) =>
        Client((string)(await LoginOk(telephone, motDePasse))["accessToken"]!);

    /// <summary>A member created by a new admin, then with their own password (no forced change).</summary>
    private async Task<(Acteur Admin, Guid Id, string Telephone)> MembreAsync(string nom = "Esther Mbassi")
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);
        var tel = Telephone();
        var cree = await admin.Envoyer("/api/v1/admin/utilisateurs", new { telephone = tel, nom, motDePasse = Provisoire });
        var c = await SessionAsync(tel, Provisoire);
        (await c.PutAsJsonAsync("/api/v1/auth/mot-de-passe", new { ancien = Provisoire, nouveau = Nouveau }))
            .StatusCode.Should().Be(HttpStatusCode.NoContent);
        return (admin, (Guid)cree["id"]!, tel);
    }

    // ── List ────────────────────────────────────────────────────────

    [Fact]
    public async Task Liste_RechercheParNomOuTelephone_Paginee_SansMotDePasse()
    {
        var suffixe = Guid.NewGuid().ToString("N")[..8];
        var (admin, id, tel) = await MembreAsync($"Ngono {suffixe}");

        var parNom = await admin.Lire($"/api/v1/admin/utilisateurs?recherche=ngono%20{suffixe.ToUpperInvariant()}");
        var item = parNom["items"]!.AsArray().Single()!;
        ((Guid)item["id"]!).Should().Be(id);
        ((string)item["telephone"]!).Should().Be(tel);
        ((string)item["role"]!).Should().Be("Membre");
        ((bool)item["estActif"]!).Should().BeTrue();
        ((bool)item["doitChangerMotDePasse"]!).Should().BeFalse();
        item["createdAt"].Should().NotBeNull();
        ((int)parNom["totalCount"]!).Should().Be(1);

        // By phone: part of the number, spaces typed by the admin ignored.
        var parTelephone = await admin.Lire($"/api/v1/admin/utilisateurs?recherche={Uri.EscapeDataString(tel[4..7] + " " + tel[7..])}");
        parTelephone["items"]!.AsArray().Select(i => (Guid)i!["id"]!).Should().Contain(id);

        // Too few digits to be a phone number (country code alone, one digit): no phone match.
        foreach (var court in new[] { "237", "6", "+237 6" })
        {
            var r = await admin.Lire($"/api/v1/admin/utilisateurs?recherche={Uri.EscapeDataString(court)}&pageSize=100");
            r["items"]!.AsArray().Should().OnlyContain(i => ((string)i!["nom"]!).Contains(court.Trim()), court);
        }

        // Paginated.
        var page = await admin.Lire("/api/v1/admin/utilisateurs?page=2&pageSize=1");
        page["items"]!.AsArray().Should().HaveCount(1);
        ((int)page["page"]!).Should().Be(2);
        ((int)page["totalPages"]!).Should().Be((int)page["totalCount"]!);

        // Never any password nor hash.
        var tous = (await admin.Lire("/api/v1/admin/utilisateurs?pageSize=100"))["items"]!.AsArray();
        tous.Should().NotBeEmpty();
        tous.SelectMany(i => i!.AsObject().Select(p => p.Key)).Distinct().Should().BeEquivalentTo(
            "id", "nom", "telephone", "role", "estActif", "doitChangerMotDePasse", "createdAt");
    }

    [Fact]
    public async Task Liste_JokersSaisisCherchesTelsQuels()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);

        var r = await admin.Lire("/api/v1/admin/utilisateurs?recherche=%25_%25");

        ((int)r["totalCount"]!).Should().Be(0);
    }

    [Fact]
    public async Task Liste_PageEnorme_PasDeDebordement()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);

        var r = await admin.Lire($"/api/v1/admin/utilisateurs?page={int.MaxValue}&pageSize=100");

        r["items"]!.AsArray().Should().BeEmpty();
    }

    // ── Creation ────────────────────────────────────────────────────

    [Fact]
    public async Task Creation_SansMotDePasse_LApiLeGenereEtLeRenvoie_SaisiJamaisRenvoye()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);
        var tel = Telephone();

        var genere = await admin.Envoyer("/api/v1/admin/utilisateurs", new { telephone = tel, nom = "Awa Genere" });

        var mdp = (string)genere["motDePasse"]!;
        mdp.Should().MatchRegex("^[A-HJ-NP-Za-km-z2-9]{12}$");
        ((bool)(await LoginOk(tel, mdp))["doitChangerMotDePasse"]!).Should().BeTrue();

        var saisi = await admin.Envoyer("/api/v1/admin/utilisateurs", new { telephone = Telephone(), nom = "Awa Saisi", motDePasse = Provisoire });
        saisi.AsObject().Select(p => p.Key).Should().BeEquivalentTo("id");
    }

    // ── Role ────────────────────────────────────────────────────────

    [Fact]
    public async Task Retrogradation_LAncienJetonAdminEstRefuse()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);
        var retrograde = await api.CompteAsync("Admin Retrograde", RoleUtilisateur.Admin);
        (await retrograde.Get("/api/v1/admin/utilisateurs")).StatusCode.Should().Be(HttpStatusCode.OK);

        (await admin.Put(Url(retrograde.Id, "role"), new { nouveauRole = "Membre" })).StatusCode.Should().Be(HttpStatusCode.NoContent);

        var refuse = await retrograde.Get("/api/v1/admin/utilisateurs");
        refuse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await refuse.Content.ReadAsStringAsync()).Should().Contain("SESSION_EXPIREE");
        (await retrograde.Put(Url(admin.Id, "actif"), new { actif = false })).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData(RoleUtilisateur.Membre)]
    [InlineData(RoleUtilisateur.Gestionnaire)]
    public async Task NonAdmin_403_PartoutSurLesComptes(RoleUtilisateur role)
    {
        var qui = await api.CompteAsync("Pas Admin", role);

        (await qui.Get("/api/v1/admin/utilisateurs")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await qui.Post(Url(qui.Id, "reinitialiser-mot-de-passe"))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await qui.Put(Url(qui.Id, "actif"), new { actif = false })).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // ── Reset ───────────────────────────────────────────────────────

    [Fact]
    public async Task Reinitialisation_DeuxAppareilsDeconnectes_ProvisoireImposeLeChangement()
    {
        var (admin, id, tel) = await MembreAsync();
        var appareilA = await SessionAsync(tel, Nouveau);
        var appareilB = await SessionAsync(tel, Nouveau);
        (await appareilA.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await appareilB.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);

        var r = await admin.Envoyer(Url(id, "reinitialiser-mot-de-passe"), new { motDePasse = "Remise2026x" });

        ((string)r["motDePasse"]!).Should().Be("Remise2026x");
        var refuseA = await appareilA.GetAsync(Protege);
        refuseA.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await refuseA.Content.ReadAsStringAsync()).Should().Contain("SESSION_EXPIREE");
        (await appareilB.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await Login(tel, Nouveau)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        var login = await LoginOk(tel, "Remise2026x");
        ((bool)login["doitChangerMotDePasse"]!).Should().BeTrue();
        var c = Client((string)login["accessToken"]!);
        (await c.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await c.PutAsJsonAsync("/api/v1/auth/mot-de-passe", new { ancien = "Remise2026x", nouveau = "Encore2026x" }))
            .StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await (await SessionAsync(tel, "Encore2026x")).GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Reinitialisation_RefreshTokensRevoques()
    {
        var (admin, id, tel) = await MembreAsync();
        var login = await LoginOk(tel, Nouveau);

        await admin.Envoyer(Url(id, "reinitialiser-mot-de-passe"));

        (await api.CreateClient().PostAsJsonAsync("/api/v1/auth/refresh", new { refreshToken = (string)login["refreshToken"]! }))
            .StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Reinitialisation_SansMotDePasse_EnGenereUnConforme_QuiPermetDeSeConnecter()
    {
        var (admin, id, tel) = await MembreAsync();

        var r = await admin.Envoyer(Url(id, "reinitialiser-mot-de-passe"), new { });

        var mdp = (string)r["motDePasse"]!;
        mdp.Should().MatchRegex("^[A-HJ-NP-Za-km-z2-9]{12}$");
        ((bool)(await LoginOk(tel, mdp))["doitChangerMotDePasse"]!).Should().BeTrue();

        // The list shows the forced change, never the password.
        var liste = (await admin.Lire($"/api/v1/admin/utilisateurs?recherche={Uri.EscapeDataString(tel)}")).ToJsonString();
        liste.Should().NotContain(mdp).And.Contain("\"doitChangerMotDePasse\":true");
    }

    [Fact]
    public async Task Reinitialisation_SansCorps_GenereAussi()
    {
        var (admin, id, _) = await MembreAsync();

        var r = await admin.Http.PostAsync(Url(id, "reinitialiser-mot-de-passe"), null);

        r.StatusCode.Should().Be(HttpStatusCode.OK, await r.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Reinitialisation_CompteInconnu_404()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);

        (await admin.Post(Url(Guid.NewGuid(), "reinitialiser-mot-de-passe"))).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Reinitialisation_MotDePasseFaible_400_RienNeChange()
    {
        var (admin, id, tel) = await MembreAsync();
        var session = await SessionAsync(tel, Nouveau);

        var r = await admin.Post(Url(id, "reinitialiser-mot-de-passe"), new { motDePasse = "abc" });

        r.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await r.Content.ReadAsStringAsync()).Should().Contain("au moins 8 caractères");
        await LoginOk(tel, Nouveau);
        (await session.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // ── Voluntary change ────────────────────────────────────────────

    [Fact]
    public async Task ChangementVolontaire_SurA_LeJetonDeBTombe_AReconnecte()
    {
        var (_, _, tel) = await MembreAsync();
        var appareilA = await SessionAsync(tel, Nouveau);
        var appareilB = await SessionAsync(tel, Nouveau);

        (await appareilA.PutAsJsonAsync("/api/v1/auth/mot-de-passe", new { ancien = Nouveau, nouveau = "Autre2026xx" }))
            .StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await appareilB.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        // A logs in again with the new password (what the web and mobile clients do).
        (await (await SessionAsync(tel, "Autre2026xx")).GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task JetonPerime_EnvoyeAvecLaConnexion_NeLaBloquePas()
    {
        var (admin, id, tel) = await MembreAsync();
        var ancien = await SessionAsync(tel, Nouveau);
        var mdp = (string)(await admin.Envoyer(Url(id, "reinitialiser-mot-de-passe")))["motDePasse"]!;

        // The mobile app sends its (stale) token on every call, the login included.
        (await Login(tel, mdp, ancien)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // ── Activation ──────────────────────────────────────────────────

    [Fact]
    public async Task Desactivation_PlusDeConnexion_JetonsRefuses_PuisReactivation()
    {
        var (admin, id, tel) = await MembreAsync();
        var session = await SessionAsync(tel, Nouveau);
        (await session.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await admin.Put(Url(id, "actif"), new { actif = false })).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await session.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await Login(tel, Nouveau)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        var liste = await admin.Lire($"/api/v1/admin/utilisateurs?recherche={Uri.EscapeDataString(tel)}");
        ((bool)liste["items"]![0]!["estActif"]!).Should().BeFalse();

        (await admin.Put(Url(id, "actif"), new { actif = true })).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await (await SessionAsync(tel, Nouveau)).GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Activation_CompteInconnu_404_CorpsInvalide_400()
    {
        var admin = await api.CompteAsync("Admin PJLSV", RoleUtilisateur.Admin);

        (await admin.Put(Url(Guid.NewGuid(), "actif"), new { actif = false })).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.Put(Url(admin.Id, "actif"), new { })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task DernierAdminActif_NePeutNiSeDesactiverNiPerdreLeRole()
    {
        var admin = await api.CompteAsync("Admin Unique", RoleUtilisateur.Admin);
        var autres = await AutresAdminsActifsDesactivesAsync(admin.Id);
        try
        {
            var desactiver = await admin.Put(Url(admin.Id, "actif"), new { actif = false });
            desactiver.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            (await desactiver.Content.ReadAsStringAsync()).Should().Contain("dernier administrateur actif");

            var retrograder = await admin.Put(Url(admin.Id, "role"), new { nouveauRole = "Membre" });
            retrograder.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            (await retrograder.Content.ReadAsStringAsync()).Should().Contain("dernier administrateur actif");

            // Still Admin and active.
            (await admin.Get("/api/v1/admin/utilisateurs")).StatusCode.Should().Be(HttpStatusCode.OK);

            // With a second active admin, both become possible.
            var second = await api.CompteAsync("Admin Second", RoleUtilisateur.Admin);
            (await second.Put(Url(admin.Id, "role"), new { nouveauRole = "Gestionnaire" })).StatusCode.Should().Be(HttpStatusCode.NoContent);
            (await second.Put(Url(second.Id, "actif"), new { actif = false })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        }
        finally
        {
            await ReactiverAsync(autres);
        }
    }

    /// <summary>
    /// Deactivates (directly in the database) every active Admin but <paramref name="garde"/>, so that it is the
    /// last one; returns them for <see cref="ReactiverAsync"/>. The collection's tests run one at a time.
    /// </summary>
    private async Task<List<UtilisateurId>> AutresAdminsActifsDesactivesAsync(Guid garde)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TontineDbContext>();
        var id = UtilisateurId.From(garde);
        var autres = await db.Utilisateurs
            .Where(u => u.Role == RoleUtilisateur.Admin && u.EstActif && u.Id != id)
            .Select(u => u.Id).ToListAsync();
        await db.Utilisateurs.Where(u => autres.Contains(u.Id)).ExecuteUpdateAsync(s => s.SetProperty(u => u.EstActif, false));
        await OublierEtatsAsync(autres);
        return autres;
    }

    private async Task ReactiverAsync(List<UtilisateurId> ids)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TontineDbContext>();
        await db.Utilisateurs.Where(u => ids.Contains(u.Id)).ExecuteUpdateAsync(s => s.SetProperty(u => u.EstActif, true));
        await OublierEtatsAsync(ids);
    }

    /// <summary>Drops the cached session states of accounts changed directly in the database (read again from it).</summary>
    private async Task OublierEtatsAsync(IEnumerable<UtilisateurId> ids)
    {
        var redis = api.Services.GetRequiredService<IConnectionMultiplexer>().GetDatabase();
        foreach (var id in ids)
            await redis.KeyDeleteAsync(EtatSessionService.Cle(id.Value));
    }

    // ── Session state cache ─────────────────────────────────────────

    [Fact]
    public async Task EtatAbsentDuCache_LuEnBase_RequeteServie_PuisMisEnCache()
    {
        var (_, id, tel) = await MembreAsync();
        var session = await SessionAsync(tel, Nouveau);
        var redis = api.Services.GetRequiredService<IConnectionMultiplexer>().GetDatabase();
        await redis.KeyDeleteAsync(EtatSessionService.Cle(id));

        (await session.GetAsync(Protege)).StatusCode.Should().Be(HttpStatusCode.OK);

        ((string?)await redis.StringGetAsync(EtatSessionService.Cle(id))).Should().Be("1|1");
    }

    [Fact]
    public async Task RedisNeRepondPas_EtatLuEnBase()
    {
        var (_, id, _) = await MembreAsync();
        var panne = new Mock<IConnectionMultiplexer>();
        panne.Setup(m => m.GetDatabase(It.IsAny<int>(), It.IsAny<object?>()))
            .Throws(new RedisConnectionException(ConnectionFailureType.UnableToConnect, "redis en panne"));
        using var scope = api.Services.CreateScope();
        var service = new EtatSessionService(panne.Object, scope.ServiceProvider.GetRequiredService<TontineDbContext>(),
            NullLogger<EtatSessionService>.Instance);

        var etat = await service.ObtenirAsync(id);

        etat.Should().Be(new EtatSession(1, true));
        await service.ActualiserAsync(id, new EtatSession(1, true)); // logged, never thrown
        (await service.ObtenirAsync(Guid.NewGuid())).Should().BeNull();
    }

    [Fact]
    public async Task JetonSansIdentifiantLisible_401()
    {
        using var scope = api.Services.CreateScope();
        var cfg = scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Configuration.IConfiguration>();
        var cle = new Microsoft.IdentityModel.Tokens.SymmetricSecurityKey(System.Text.Encoding.UTF8.GetBytes(cfg["Jwt:Secret"]!));
        var jeton = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().WriteToken(new System.IdentityModel.Tokens.Jwt.JwtSecurityToken(
            issuer: cfg["Jwt:Issuer"] ?? "TontinesApp", audience: cfg["Jwt:Audience"] ?? "TontinesApp",
            claims: [new("sub", "pas-un-guid"), new(System.Security.Claims.ClaimTypes.Role, "Admin")],
            expires: DateTime.UtcNow.AddMinutes(5),
            signingCredentials: new Microsoft.IdentityModel.Tokens.SigningCredentials(cle, Microsoft.IdentityModel.Tokens.SecurityAlgorithms.HmacSha256)));

        var r = await Client(jeton).GetAsync("/api/v1/admin/utilisateurs");

        r.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await r.Content.ReadAsStringAsync()).Should().Contain("SESSION_EXPIREE");
    }

    [Fact]
    public async Task JetonDUnCompteInexistant_401()
    {
        using var scope = api.Services.CreateScope();
        var fantome = Utilisateur.Create(Telephone(), "Fantôme", "hash-non-utilise", RoleUtilisateur.Admin);
        var jeton = scope.ServiceProvider.GetRequiredService<IJwtService>().GenerateAccessToken(fantome);

        (await Client(jeton).GetAsync("/api/v1/admin/utilisateurs")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }
}
