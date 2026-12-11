using Domain.IdentityManagement;
using Domain.IdentityManagement.Events;
using Domain.IdentityManagement.ValueObjects;

namespace DomainUnitsTest;

public class UtilisateurTests
{
    private static Utilisateur CreateDefaultUtilisateur(
        string telephone = "+22670001234",
        string nom = "Moussa Diop",
        string motDePasseHash = "$2a$11$fakehashfortest000000000000000000000000000000",
        RoleUtilisateur role = RoleUtilisateur.Membre)
    {
        return Utilisateur.Create(telephone, nom, motDePasseHash, role);
    }

    [Fact]
    public void Create_WithValidParameters_Succeeds()
    {
        var utilisateur = CreateDefaultUtilisateur();

        Assert.Equal("+22670001234", utilisateur.Telephone.Value);
        Assert.Equal("Moussa Diop", utilisateur.Nom);
        Assert.Equal(RoleUtilisateur.Membre, utilisateur.Role);
        Assert.True(utilisateur.EstActif);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public void Create_WithEmptyTelephone_ThrowsArgumentException(string? telephone)
    {
        Assert.Throws<ArgumentException>(() =>
            Utilisateur.Create(telephone!, "Nom", "$2a$11$fakehash000000000000000000000000000000000000"));
    }

    [Fact]
    public void Create_WithInvalidTelephone_NoPlusPrefix_ThrowsArgumentException()
    {
        Assert.Throws<ArgumentException>(() =>
            Utilisateur.Create("221770001234", "Nom", "$2a$11$fakehash000000000000000000000000000000000000"));
    }

    [Fact]
    public void Create_RaisesUtilisateurInscritEvent()
    {
        var utilisateur = CreateDefaultUtilisateur();

        var domainEvent = Assert.Single(utilisateur.DomainEvents);
        var inscritEvent = Assert.IsType<UtilisateurInscritEvent>(domainEvent);
        Assert.Equal("+22670001234", inscritEvent.Telephone);
        Assert.Equal("Moussa Diop", inscritEvent.Nom);
    }

    [Fact]
    public void Desactiver_SetsEstActifFalse()
    {
        var utilisateur = CreateDefaultUtilisateur();

        utilisateur.Desactiver();

        Assert.False(utilisateur.EstActif);
    }

    [Fact]
    public void Activer_SetsEstActifTrue()
    {
        var utilisateur = CreateDefaultUtilisateur();
        utilisateur.Desactiver();

        utilisateur.Activer();

        Assert.True(utilisateur.EstActif);
    }

    [Fact]
    public void ChangerRole_UpdatesRole()
    {
        var utilisateur = CreateDefaultUtilisateur();

        utilisateur.ChangerRole(RoleUtilisateur.Admin);

        Assert.Equal(RoleUtilisateur.Admin, utilisateur.Role);
    }

    [Fact]
    public void Create_NormalizesE164Telephone()
    {
        var utilisateur = Utilisateur.Create("+226 70 00 12 34", "Test", "$2a$11$fakehash000000000000000000000000000000000000");

        Assert.Equal("+22670001234", utilisateur.Telephone.Value);
    }

    [Fact]
    public void TelephoneId_Create_WithValidE164_Succeeds()
    {
        var tel = TelephoneId.Create("+22670000000");
        Assert.Equal("+22670000000", tel.Value);
    }

    [Fact]
    public void TelephoneId_Create_WithInvalidFormat_Throws()
    {
        Assert.Throws<ArgumentException>(() => TelephoneId.Create("0670000000"));
    }

    [Fact]
    public void MotDePasseHash_ToString_ReturnsRedacted()
    {
        var hash = MotDePasseHash.FromHash("$2a$11$somehash");
        Assert.Equal("***REDACTED***", hash.ToString());
    }

    [Fact]
    public void MotDePasseHash_FromHash_WithEmpty_Throws()
    {
        Assert.Throws<ArgumentException>(() => MotDePasseHash.FromHash(""));
    }

    [Fact]
    public void Create_ParDefaut_NeDoitPasChangerMotDePasse()
    {
        Assert.False(CreateDefaultUtilisateur().DoitChangerMotDePasse);
    }

    [Fact]
    public void Create_CompteProvisoire_DoitChangerMotDePasse()
    {
        var u = Utilisateur.Create("+237670000001", "Awa", "$2a$11$provisoire", RoleUtilisateur.Membre, doitChangerMotDePasse: true);
        Assert.True(u.DoitChangerMotDePasse);
    }

    [Fact]
    public void ChangerMotDePasse_RemplaceLeHash_EtLeveLeDrapeau()
    {
        var u = Utilisateur.Create("+237670000001", "Awa", "$2a$11$provisoire", RoleUtilisateur.Membre, doitChangerMotDePasse: true);

        u.ChangerMotDePasse("$2a$11$nouveau");

        Assert.Equal("$2a$11$nouveau", u.MotDePasseHash.Value);
        Assert.False(u.DoitChangerMotDePasse);
    }

    [Fact]
    public void ChangerMotDePasse_HashVide_Refuse()
    {
        var u = CreateDefaultUtilisateur();
        Assert.Throws<ArgumentException>(() => u.ChangerMotDePasse(" "));
    }

    [Fact]
    public void PromouvoirAdministrateurAmorce_AdminActifSansChangementForce_MotDePasseInchange()
    {
        var u = Utilisateur.Create("+237670000001", "Awa", "$2a$11$hash", RoleUtilisateur.Membre, doitChangerMotDePasse: true);
        u.Desactiver();

        u.PromouvoirAdministrateurAmorce();

        Assert.Equal(RoleUtilisateur.Admin, u.Role);
        Assert.True(u.EstActif);
        Assert.False(u.DoitChangerMotDePasse);
        Assert.Equal("$2a$11$hash", u.MotDePasseHash.Value);
    }

    [Fact]
    public void Create_VersionMotDePasse_Zero()
    {
        Assert.Equal(0, CreateDefaultUtilisateur().VersionMotDePasse);
    }

    [Fact]
    public void ChangerMotDePasse_IncrementeLaVersion()
    {
        var u = CreateDefaultUtilisateur();

        u.ChangerMotDePasse("$2a$11$un");
        u.ChangerMotDePasse("$2a$11$deux");

        Assert.Equal(2, u.VersionMotDePasse);
    }

    [Fact]
    public void ReinitialiserMotDePasse_RemplaceLeHash_RemetLeDrapeau_EtIncrementeLaVersion()
    {
        var u = CreateDefaultUtilisateur();
        u.ChangerMotDePasse("$2a$11$choisi");

        u.ReinitialiserMotDePasse("$2a$11$provisoire");

        Assert.Equal("$2a$11$provisoire", u.MotDePasseHash.Value);
        Assert.True(u.DoitChangerMotDePasse);
        Assert.Equal(2, u.VersionMotDePasse);
        Assert.True(u.EstActif);
    }

    [Fact]
    public void ReinitialiserMotDePasse_HashVide_Refuse_RienNeChange()
    {
        var u = CreateDefaultUtilisateur();

        Assert.Throws<ArgumentException>(() => u.ReinitialiserMotDePasse(""));

        Assert.Equal(0, u.VersionMotDePasse);
        Assert.False(u.DoitChangerMotDePasse);
    }

    [Fact]
    public void ChangerRole_ChangementReel_IncrementeLaVersion_MemeRole_Non()
    {
        var u = CreateDefaultUtilisateur();

        u.ChangerRole(RoleUtilisateur.Membre);
        Assert.Equal(0, u.VersionMotDePasse);

        u.ChangerRole(RoleUtilisateur.Admin);
        Assert.Equal(RoleUtilisateur.Admin, u.Role);
        Assert.Equal(1, u.VersionMotDePasse);
    }
}
