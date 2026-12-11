namespace AuthHandlerTests;

using Application.IdentityManagement.Commands.ChangerMotDePasse;
using Application.IdentityManagement.Services;
using Domain.Common;
using Domain.IdentityManagement;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;
using Moq;

public class ChangerMotDePasseCommandHandlerTests
{
    private readonly Mock<IUtilisateurRepository> _repo = new();
    private readonly Mock<IUnitOfWork> _uow = new();
    private readonly Mock<IPasswordHasher> _hasher = new();
    private readonly Mock<IRefreshTokenService> _refresh = new();
    private readonly Mock<ILoginAttemptService> _tentatives = new();
    private readonly Mock<IEtatSessionService> _etat = new();
    private readonly Utilisateur _u = Utilisateur.Create("+237670000001", "Awa", "$provisoire", RoleUtilisateur.Membre, doitChangerMotDePasse: true);

    public ChangerMotDePasseCommandHandlerTests()
    {
        _repo.Setup(r => r.GetByIdAsync(_u.Id, It.IsAny<CancellationToken>())).ReturnsAsync(_u);
        _hasher.Setup(h => h.Verify("Provisoire1", "$provisoire")).Returns(true);
        _hasher.Setup(h => h.Hash("Nouveau2026")).Returns("$nouveau");
    }

    private ChangerMotDePasseCommandHandler Handler() =>
        new(_repo.Object, _uow.Object, _hasher.Object, _refresh.Object, _tentatives.Object, _etat.Object, Mock.Of<ILogger<ChangerMotDePasseCommandHandler>>());

    [Fact]
    public async Task AncienCorrect_ChangeLeMotDePasse_LeveLeDrapeau_EtRevoqueLesSessions()
    {
        await Handler().Handle(new ChangerMotDePasseCommand(_u.Id.Value, "Provisoire1", "Nouveau2026"), default);

        Assert.Equal("$nouveau", _u.MotDePasseHash.Value);
        Assert.False(_u.DoitChangerMotDePasse);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
        _refresh.Verify(r => r.RevokeAsync(_u.Id.Value, It.IsAny<CancellationToken>()), Times.Once);
        _tentatives.Verify(t => t.ResetAttemptsAsync("+237670000001", It.IsAny<CancellationToken>()), Times.Once);
        // The previous sessions end: new password version, cached state dropped.
        Assert.Equal(1, _u.VersionMotDePasse);
        _etat.Verify(e => e.ActualiserAsync(_u.Id.Value, new EtatSession(1, true), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task RevocationEnEchec_LeChangementResteReussi()
    {
        _refresh.Setup(r => r.RevokeAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>())).ThrowsAsync(new TimeoutException("redis"));

        await Handler().Handle(new ChangerMotDePasseCommand(_u.Id.Value, "Provisoire1", "Nouveau2026"), default);

        Assert.Equal("$nouveau", _u.MotDePasseHash.Value);
        Assert.False(_u.DoitChangerMotDePasse);
    }

    [Fact]
    public async Task CompteVerrouille_Refuse_SansVerifierNiModifier()
    {
        _tentatives.Setup(t => t.IsLockedOutAsync("+237670000001", It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Handler().Handle(new ChangerMotDePasseCommand(_u.Id.Value, "Provisoire1", "Nouveau2026"), default));

        Assert.Equal(ChangerMotDePasseCommandHandler.MessageVerrouille, ex.Message);
        _hasher.Verify(h => h.Verify(It.IsAny<string>(), It.IsAny<string>()), Times.Never);
        Assert.Equal("$provisoire", _u.MotDePasseHash.Value);
    }

    [Fact]
    public async Task AncienFaux_Refuse_SansRienModifier()
    {
        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Handler().Handle(new ChangerMotDePasseCommand(_u.Id.Value, "Faux12345", "Nouveau2026"), default));

        Assert.Equal("Mot de passe actuel incorrect", ex.Message);
        Assert.Equal("$provisoire", _u.MotDePasseHash.Value);
        Assert.True(_u.DoitChangerMotDePasse);
        _uow.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
        _refresh.Verify(r => r.RevokeAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()), Times.Never);
        _tentatives.Verify(t => t.RegisterFailedAttemptAsync("+237670000001", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData("Provisoire1", "abc")]
    [InlineData("Provisoire1", "sansmajuscule1")]
    [InlineData("Provisoire1", "Provisoire1")] // same as the current one
    [InlineData("", "Nouveau2026")]
    public void Validateur_RefuseNouveauFaibleOuIdentique(string ancien, string nouveau)
    {
        Assert.False(new ChangerMotDePasseCommandValidator().Validate(new ChangerMotDePasseCommand(Guid.NewGuid(), ancien, nouveau)).IsValid);
    }

    [Fact]
    public void Commande_NAfficheJamaisLesMotsDePasse()
    {
        var texte = new ChangerMotDePasseCommand(Guid.NewGuid(), "Provisoire1", "Nouveau2026").ToString();
        Assert.DoesNotContain("Provisoire1", texte);
        Assert.DoesNotContain("Nouveau2026", texte);
    }
}
