namespace Application.IdentityManagement.Queries.ListerUtilisateurs;

using Application.Common;

/// <summary>
/// The accounts of the platform, for the administrator: one page, filtered by part of the name or of the phone
/// number. No password nor hash is ever returned.
/// </summary>
public sealed record ListerUtilisateursQuery(string? Recherche, int Page = 1, int PageSize = 20)
    : IQuery<ListeUtilisateursResult>;

/// <summary>An account in the administrator's list.</summary>
public sealed record UtilisateurAdminDto(
    Guid Id,
    string Nom,
    string Telephone,
    string Role,
    bool EstActif,
    bool DoitChangerMotDePasse,
    DateTime CreatedAt);

public sealed record ListeUtilisateursResult(
    IReadOnlyList<UtilisateurAdminDto> Items,
    int TotalCount,
    int Page,
    int PageSize,
    int TotalPages);
