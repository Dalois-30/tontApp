namespace AuthHandlerTests;

using Application.IdentityManagement.Commands.ChangerActivation;
using Application.IdentityManagement.Commands.ChangerRole;
using Application.IdentityManagement.Commands.ReinitialiserMotDePasse;
using Application.IdentityManagement.Queries.ListerUtilisateurs;
using Application.IdentityManagement.Services;
using Domain.Common;
using Domain.IdentityManagement;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;
using Moq;

/// <summary>
/// Account management by the administrator: reset (typed or generated provisional password, sessions ended),
/// activation, and the guard that keeps at least one active administrator.
/// </summary>
public class GestionDesComptesHandlersTests
{
    private readonly Mock<IUtilisateurRepository> _repo = new();
    private readonly Mock<IUnitOfWork> _uow = new();
    private readonly Mock<IPasswordHasher> _hasher = new();
    private readonly Mock<IRefreshTokenService> _refresh = new();
    private readonly Mock<IEtatSessionService> _etat = new();
    private readonly Mock<ILoginAttemptService> _tentatives = new();
    private readonly Utilisateur _membre = Utilisateur.Create("+237670000001", "Awa", "$ancien");
    private readonly Utilisateur _admin = Utilisateur.Create("+237670000002", "Chef", "$admin", RoleUtilisateur.Admin);

    public GestionDesComptesHandlersTests()
    {
        _repo.Setup(r => r.GetByIdAsync(_membre.Id, It.IsAny<CancellationToken>())).ReturnsAsync(_membre);
        _repo.Setup(r => r.GetByIdAsync(_admin.Id, It.IsAny<CancellationToken>())).ReturnsAsync(_admin);
        _hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns<string>(m => "$h:" + m);
    }

    private ReinitialiserMotDePasseCommandHandler Reinitialiser() =>
        new(_repo.Object, _uow.Object, _hasher.Object, _refresh.Object, _etat.Object, _tentatives.Object,
            Mock.Of<ILogger<ReinitialiserMotDePasseCommandHandler>>());

    private ChangerActivationCommandHandler Activation() =>
        new(_repo.Object, _uow.Object, _refresh.Object, _etat.Object, Mock.Of<ILogger<ChangerActivationCommandHandler>>());

    private ChangerRoleCommandHandler Role() =>
        new(_repo.Object, _uow.Object, _refresh.Object, _etat.Object, Mock.Of<ILogger<ChangerRoleCommandHandler>>());

    private void AdminsActifs(int n) =>
        _repo.Setup(r => r.CompterAdminsActifsAsync(It.IsAny<CancellationToken>())).ReturnsAsync(n);

    // ── Reset ───────────────────────────────────────────────────────

    [Fact]
    public async Task Reinitialiser_MotDePasseSaisi_LeRenvoie_DrapeauVersion_SessionsTerminees()
    {
        var mdp = await Reinitialiser().Handle(new ReinitialiserMotDePasseCommand(_membre.Id.Value, "Provisoire2026"), default);

        Assert.Equal("Provisoire2026", mdp);
        Assert.Equal("$h:Provisoire2026", _membre.MotDePasseHash.Value);
        Assert.True(_membre.DoitChangerMotDePasse);
        Assert.Equal(1, _membre.VersionMotDePasse);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
        _etat.Verify(e => e.ActualiserAsync(_membre.Id.Value, new EtatSession(1, true), CancellationToken.None), Times.Once);
        _refresh.Verify(r => r.RevokeAsync(_membre.Id.Value, CancellationToken.None), Times.Once);
        _tentatives.Verify(t => t.ResetAttemptsAsync("+237670000001", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task Reinitialiser_SansMotDePasse_EnGenereUnConforme(string? saisi)
    {
        var mdp = await Reinitialiser().Handle(new ReinitialiserMotDePasseCommand(_membre.Id.Value, saisi), default);

        Assert.True(new ReinitialiserMotDePasseCommandValidator()
            .Validate(new ReinitialiserMotDePasseCommand(Guid.NewGuid(), mdp)).IsValid);
        Assert.Equal("$h:" + mdp, _membre.MotDePasseHash.Value);
    }

    [Fact]
    public async Task Reinitialiser_CompteInconnu_KeyNotFound_RienNestEnregistre()
    {
        await Assert.ThrowsAsync<KeyNotFoundException>(() =>
            Reinitialiser().Handle(new ReinitialiserMotDePasseCommand(Guid.NewGuid(), null), default));

        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Reinitialiser_RevocationEnEchec_LaReinitialisationResteFaite()
    {
        _refresh.Setup(r => r.RevokeAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>())).ThrowsAsync(new TimeoutException("redis"));
        _tentatives.Setup(t => t.ResetAttemptsAsync(It.IsAny<string>(), It.IsAny<CancellationToken>())).ThrowsAsync(new TimeoutException("redis"));

        var mdp = await Reinitialiser().Handle(new ReinitialiserMotDePasseCommand(_membre.Id.Value, "Provisoire2026"), default);

        Assert.Equal("Provisoire2026", mdp);
        Assert.Equal(1, _membre.VersionMotDePasse);
    }

    [Theory]
    [InlineData("abc")]
    [InlineData("toutenminuscule1")]
    [InlineData("SansChiffre")]
    public void Reinitialiser_MotDePasseFaible_Invalide(string faible)
    {
        Assert.False(new ReinitialiserMotDePasseCommandValidator()
            .Validate(new ReinitialiserMotDePasseCommand(Guid.NewGuid(), faible)).IsValid);
    }

    [Fact]
    public void Commande_NAfficheJamaisLeMotDePasse()
    {
        Assert.DoesNotContain("Secret2026", new ReinitialiserMotDePasseCommand(Guid.NewGuid(), "Secret2026").ToString());
    }

    // ── Generator ───────────────────────────────────────────────────

    [Fact]
    public void Generateur_ConformeEtSansCaracteresAmbigus()
    {
        var vus = new HashSet<string>();
        for (var i = 0; i < 500; i++)
        {
            var mdp = GenerateurMotDePasse.Generer();
            Assert.True(mdp.Length >= 10);
            Assert.Contains(mdp, char.IsUpper);
            Assert.Contains(mdp, char.IsLower);
            Assert.Contains(mdp, char.IsDigit);
            Assert.DoesNotContain(mdp, c => "0O1lI".Contains(c));
            vus.Add(mdp);
        }
        Assert.Equal(500, vus.Count);
    }

    // ── Activation ──────────────────────────────────────────────────

    [Fact]
    public async Task Desactiver_UnMembre_SessionsTerminees()
    {
        await Activation().Handle(new ChangerActivationCommand(_membre.Id.Value, false), default);

        Assert.False(_membre.EstActif);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
        _etat.Verify(e => e.ActualiserAsync(_membre.Id.Value, new EtatSession(0, false), It.IsAny<CancellationToken>()), Times.Once);
        _refresh.Verify(r => r.RevokeAsync(_membre.Id.Value, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Reactiver_UnMembre_EtatInvalide()
    {
        _membre.Desactiver();

        await Activation().Handle(new ChangerActivationCommand(_membre.Id.Value, true), default);

        Assert.True(_membre.EstActif);
        _etat.Verify(e => e.ActualiserAsync(_membre.Id.Value, new EtatSession(0, true), It.IsAny<CancellationToken>()), Times.Once);
        _refresh.Verify(r => r.RevokeAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Desactiver_LeDernierAdminActif_Refuse()
    {
        AdminsActifs(1);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Activation().Handle(new ChangerActivationCommand(_admin.Id.Value, false), default));

        Assert.Equal(ChangerActivationCommandHandler.MessageDernierAdmin, ex.Message);
        Assert.True(_admin.EstActif);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Desactiver_UnAdmin_SilEnResteUnAutre()
    {
        AdminsActifs(2);

        await Activation().Handle(new ChangerActivationCommand(_admin.Id.Value, false), default);

        Assert.False(_admin.EstActif);
    }

    [Fact]
    public async Task Activation_CompteInconnu_KeyNotFound()
    {
        await Assert.ThrowsAsync<KeyNotFoundException>(() =>
            Activation().Handle(new ChangerActivationCommand(Guid.NewGuid(), false), default));
    }

    // ── Role ────────────────────────────────────────────────────────

    [Fact]
    public async Task RetirerLeRoleAdmin_DuDernierAdminActif_Refuse()
    {
        AdminsActifs(1);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Role().Handle(new ChangerRoleCommand(_admin.Id.Value, "Membre"), default));

        Assert.Equal(ChangerActivationCommandHandler.MessageDernierAdmin, ex.Message);
        Assert.Equal(RoleUtilisateur.Admin, _admin.Role);
    }

    [Fact]
    public async Task RetirerLeRoleAdmin_SilEnResteUnAutre_Accepte()
    {
        AdminsActifs(2);

        await Role().Handle(new ChangerRoleCommand(_admin.Id.Value, "Gestionnaire"), default);

        Assert.Equal(RoleUtilisateur.Gestionnaire, _admin.Role);
        // The tokens carry the role: every session ends.
        Assert.Equal(1, _admin.VersionMotDePasse);
        _etat.Verify(e => e.ActualiserAsync(_admin.Id.Value, new EtatSession(1, true), CancellationToken.None), Times.Once);
        _refresh.Verify(r => r.RevokeAsync(_admin.Id.Value, CancellationToken.None), Times.Once);
    }

    [Fact]
    public async Task RetirerLeRoleAdmin_DUnAdminDesactive_Accepte_SansCompterLesAdmins()
    {
        AdminsActifs(1);
        _admin.Desactiver();

        await Role().Handle(new ChangerRoleCommand(_admin.Id.Value, "Membre"), default);

        Assert.Equal(RoleUtilisateur.Membre, _admin.Role);
        _repo.Verify(r => r.CompterAdminsActifsAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task MemeRole_RienNeChange_SessionsGardees()
    {
        await Role().Handle(new ChangerRoleCommand(_membre.Id.Value, "Membre"), default);

        Assert.Equal(0, _membre.VersionMotDePasse);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
        _etat.Verify(e => e.ActualiserAsync(It.IsAny<Guid>(), It.IsAny<EtatSession>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task ChangerRole_DUnMembre_NeComptePasLesAdmins()
    {
        await Role().Handle(new ChangerRoleCommand(_membre.Id.Value, "Gestionnaire"), default);

        Assert.Equal(RoleUtilisateur.Gestionnaire, _membre.Role);
        _repo.Verify(r => r.CompterAdminsActifsAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── List ────────────────────────────────────────────────────────

    [Fact]
    public async Task Liste_PageEtTailleBornees_TotalDePages()
    {
        _repo.Setup(r => r.RechercherAsync("awa", 1, 100, It.IsAny<CancellationToken>()))
            .ReturnsAsync(((IReadOnlyList<Utilisateur>)[_membre], 201));
        _repo.Setup(r => r.RechercherAsync(null, ListerUtilisateursQueryHandler.PageMax, 100, It.IsAny<CancellationToken>()))
            .ReturnsAsync(((IReadOnlyList<Utilisateur>)[], 0));
        Assert.Equal(ListerUtilisateursQueryHandler.PageMax,
            (await new ListerUtilisateursQueryHandler(_repo.Object).Handle(new ListerUtilisateursQuery(null, int.MaxValue, 100), default)).Page);

        var res = await new ListerUtilisateursQueryHandler(_repo.Object)
            .Handle(new ListerUtilisateursQuery("  awa ", 0, 5000), default);

        Assert.Equal(1, res.Page);
        Assert.Equal(100, res.PageSize);
        Assert.Equal(3, res.TotalPages);
        var item = Assert.Single(res.Items);
        Assert.Equal(_membre.Id.Value, item.Id);
        Assert.Equal("+237670000001", item.Telephone);
        Assert.Equal("Membre", item.Role);
    }
}
