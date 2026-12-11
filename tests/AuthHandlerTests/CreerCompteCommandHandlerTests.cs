namespace AuthHandlerTests;

using Application.IdentityManagement.Commands.CreerCompte;
using Application.IdentityManagement.Services;
using Domain.IdentityManagement;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;
using Moq;

public class CreerCompteCommandHandlerTests
{
    private readonly Mock<IUtilisateurRepository> _repo = new();
    private readonly Mock<IPasswordHasher> _hasher = new();

    private CreerCompteCommandHandler Handler() =>
        new(_repo.Object, _hasher.Object, Mock.Of<ILogger<CreerCompteCommandHandler>>());

    [Theory]
    [InlineData(null, RoleUtilisateur.Membre)]
    [InlineData("gestionnaire", RoleUtilisateur.Gestionnaire)]
    [InlineData("Admin", RoleUtilisateur.Admin)]
    public async Task CreeUnCompteActif_AvecMotDePasseProvisoire(string? role, RoleUtilisateur attendu)
    {
        _hasher.Setup(h => h.Hash("Provisoire1")).Returns("$hash");
        Utilisateur? ajoute = null;
        _repo.Setup(r => r.AjouterSiTelephoneLibreAsync(It.IsAny<Utilisateur>(), It.IsAny<CancellationToken>()))
            .Callback<Utilisateur, CancellationToken>((u, _) => ajoute = u)
            .ReturnsAsync(true);

        var cree = await Handler().Handle(new CreerCompteCommand("+237670000001", " Awa ", "Provisoire1", role), default);

        Assert.NotNull(ajoute);
        Assert.Equal(cree.Id, ajoute!.Id.Value);
        Assert.Null(cree.MotDePasseGenere); // typed by the admin: never sent back
        Assert.Equal(attendu, ajoute.Role);
        Assert.Equal("Awa", ajoute.Nom);
        Assert.Equal("$hash", ajoute.MotDePasseHash.Value);
        Assert.True(ajoute.EstActif);
        Assert.True(ajoute.DoitChangerMotDePasse);
    }

    [Fact]
    public async Task TelephoneDejaPris_Refuse_SansRienModifier()
    {
        _repo.Setup(r => r.ExistsByTelephoneAsync("+237670000001", It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Handler().Handle(new CreerCompteCommand("+237670000001", "Awa", "Provisoire1", null), default));

        Assert.Equal(CreerCompteCommandHandler.MessageExisteDeja, ex.Message);
        _repo.Verify(r => r.AjouterSiTelephoneLibreAsync(It.IsAny<Utilisateur>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreationConcurrenteDuMemeTelephone_Conflit()
    {
        _hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("$hash");
        _repo.Setup(r => r.AjouterSiTelephoneLibreAsync(It.IsAny<Utilisateur>(), It.IsAny<CancellationToken>())).ReturnsAsync(false);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Handler().Handle(new CreerCompteCommand("+237670000001", "Awa", "Provisoire1", null), default));

        Assert.Equal(CreerCompteCommandHandler.MessageExisteDeja, ex.Message);
    }

    [Theory]
    [InlineData("+237670000001", "Awa", "abc", null)]           // weak password
    [InlineData("+237670000001", "Awa", "provisoire1", null)]   // no uppercase
    [InlineData("+237670000001", "Awa", "Provisoire1", "Chef")] // unknown role
    [InlineData("+237670000001", "Awa", "Provisoire1", "2")]    // numeric value of the enum
    [InlineData("0670000001", "Awa", "Provisoire1", null)]      // not E.164
    [InlineData("+237670000001", "", "Provisoire1", null)]      // no name
    public void Validateur_RefuseLesDonneesInvalides(string tel, string nom, string mdp, string? role)
    {
        var r = new CreerCompteCommandValidator().Validate(new CreerCompteCommand(tel, nom, mdp, role));
        Assert.False(r.IsValid);
    }

    [Fact]
    public void Validateur_MessagesEnFrancais()
    {
        var r = new CreerCompteCommandValidator().Validate(new CreerCompteCommand("+237670000001", "Awa", "abc", "Chef"));
        Assert.Contains(r.Errors, e => e.ErrorMessage == "Le mot de passe doit contenir au moins 8 caractères.");
        Assert.Contains(r.Errors, e => e.ErrorMessage.StartsWith("Rôle inconnu : Chef."));
    }

    [Fact]
    public void Commande_NAfficheJamaisLeMotDePasse()
    {
        Assert.DoesNotContain("Provisoire1", new CreerCompteCommand("+237670000001", "Awa", "Provisoire1", null).ToString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task SansMotDePasse_LApiEnGenereUn_EtLeRenvoie(string? mdp)
    {
        _hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns<string>(m => "$h:" + m);
        Utilisateur? ajoute = null;
        _repo.Setup(r => r.AjouterSiTelephoneLibreAsync(It.IsAny<Utilisateur>(), It.IsAny<CancellationToken>()))
            .Callback<Utilisateur, CancellationToken>((u, _) => ajoute = u)
            .ReturnsAsync(true);

        var cree = await Handler().Handle(new CreerCompteCommand("+237670000001", "Awa", mdp, null), default);

        Assert.NotNull(cree.MotDePasseGenere);
        Assert.Equal("$h:" + cree.MotDePasseGenere, ajoute!.MotDePasseHash.Value);
        Assert.True(new CreerCompteCommandValidator()
            .Validate(new CreerCompteCommand("+237670000001", "Awa", cree.MotDePasseGenere, null)).IsValid);
        Assert.True(new CreerCompteCommandValidator().Validate(new CreerCompteCommand("+237670000001", "Awa", mdp, null)).IsValid);
    }
}
