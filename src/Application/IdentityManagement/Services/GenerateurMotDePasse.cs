namespace Application.IdentityManagement.Services;

using System.Security.Cryptography;

/// <summary>
/// Random provisional passwords, easy to read out and type: same alphabet as the import script
/// (no ambiguous characters 0/O, 1/l/I), 12 characters, so always valid for the password rules (at least 8
/// characters, an upper case letter, a lower case letter, a digit).
/// </summary>
public static class GenerateurMotDePasse
{
    public const string Majuscules = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    public const string Minuscules = "abcdefghijkmnopqrstuvwxyz";
    public const string Chiffres = "23456789";
    public const int Longueur = 12;

    public static string Generer()
    {
        var tous = Majuscules + Minuscules + Chiffres;
        var caracteres = new char[Longueur];
        // One of each required class, the rest from the whole alphabet, then shuffled.
        caracteres[0] = Majuscules[RandomNumberGenerator.GetInt32(Majuscules.Length)];
        caracteres[1] = Minuscules[RandomNumberGenerator.GetInt32(Minuscules.Length)];
        caracteres[2] = Chiffres[RandomNumberGenerator.GetInt32(Chiffres.Length)];
        for (var i = 3; i < Longueur; i++)
            caracteres[i] = tous[RandomNumberGenerator.GetInt32(tous.Length)];
        RandomNumberGenerator.Shuffle(caracteres.AsSpan());
        return new string(caracteres);
    }
}
