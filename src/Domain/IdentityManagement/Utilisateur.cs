namespace Domain.IdentityManagement;

using Domain.Common;
using Domain.IdentityManagement.Events;
using Domain.IdentityManagement.ValueObjects;

public class Utilisateur : AggregateRoot<UtilisateurId>
{
    public TelephoneId Telephone { get; private set; } = null!;
    public string Nom { get; private set; }
    public MotDePasseHash MotDePasseHash { get; private set; } = null!;
    public RoleUtilisateur Role { get; private set; }
    public bool EstActif { get; private set; }
    public DateTime CreatedAt { get; private set; }
    public string? FcmToken { get; private set; }
    public bool SmsOptOut { get; private set; }

    /// <summary>
    /// True for an account created by the administration with a provisional password: until the owner
    /// chooses their own password, they can do nothing else.
    /// </summary>
    public bool DoitChangerMotDePasse { get; private set; }

    private Utilisateur() : base()
    {
        Nom = string.Empty;
    }

    private Utilisateur(
        UtilisateurId id,
        TelephoneId telephone,
        string nom,
        MotDePasseHash motDePasseHash,
        RoleUtilisateur role) : base(id)
    {
        Telephone = telephone;
        Nom = nom;
        MotDePasseHash = motDePasseHash;
        Role = role;
        EstActif = true;
        CreatedAt = DateTime.UtcNow;
    }

    public static Utilisateur Create(
        string telephone,
        string nom,
        string motDePasseHash,
        RoleUtilisateur role = RoleUtilisateur.Membre,
        bool doitChangerMotDePasse = false)
    {
        if (string.IsNullOrWhiteSpace(nom))
            throw new ArgumentException("Nom must not be empty.", nameof(nom));

        var telephoneId = TelephoneId.Create(telephone);
        var hash = MotDePasseHash.FromHash(motDePasseHash);

        var utilisateur = new Utilisateur(
            UtilisateurId.Create(),
            telephoneId,
            nom,
            hash,
            role);
        utilisateur.DoitChangerMotDePasse = doitChangerMotDePasse;

        utilisateur.AddDomainEvent(new UtilisateurInscritEvent(
            utilisateur.Id,
            telephoneId.Value,
            nom));

        return utilisateur;
    }

    /// <summary>Replaces the password (already hashed) and lifts the "must change password" flag.</summary>
    public void ChangerMotDePasse(string nouveauHash)
    {
        MotDePasseHash = MotDePasseHash.FromHash(nouveauHash);
        DoitChangerMotDePasse = false;
    }

    /// <summary>
    /// Bootstrap of the first administrator onto an existing account: Admin, active, and no forced password
    /// change (the password itself is kept).
    /// </summary>
    public void PromouvoirAdministrateurAmorce()
    {
        Role = RoleUtilisateur.Admin;
        EstActif = true;
        DoitChangerMotDePasse = false;
    }

    public void Desactiver() => EstActif = false;

    public void Activer() => EstActif = true;

    public void ChangerRole(RoleUtilisateur nouveauRole) => Role = nouveauRole;

    public void MettreAJourFcmToken(string? token) => FcmToken = token;

    public void DesactiverSms() => SmsOptOut = true;

    public void ReactiverSms() => SmsOptOut = false;
}
