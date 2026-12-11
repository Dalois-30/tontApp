namespace Application.IdentityManagement.Queries.ListerUtilisateurs;

using Application.Common;
using Domain.IdentityManagement.Repositories;

public sealed class ListerUtilisateursQueryHandler : IQueryHandler<ListerUtilisateursQuery, ListeUtilisateursResult>
{
    public const int TailleMax = 100;
    public const int PageMax = 1_000_000;

    private readonly IUtilisateurRepository _utilisateurRepository;

    public ListerUtilisateursQueryHandler(IUtilisateurRepository utilisateurRepository)
    {
        _utilisateurRepository = utilisateurRepository;
    }

    public async Task<ListeUtilisateursResult> Handle(ListerUtilisateursQuery request, CancellationToken cancellationToken)
    {
        var page = Math.Clamp(request.Page, 1, PageMax); // (page - 1) * size must not overflow
        var taille = Math.Clamp(request.PageSize, 1, TailleMax);
        var recherche = request.Recherche?.Trim();
        if (recherche?.Length > 100)
            recherche = recherche[..100];

        var (utilisateurs, total) = await _utilisateurRepository.RechercherAsync(recherche, page, taille, cancellationToken);

        var items = utilisateurs.Select(u => new UtilisateurAdminDto(
            u.Id.Value,
            u.Nom,
            u.Telephone.Value,
            u.Role.ToString(),
            u.EstActif,
            u.DoitChangerMotDePasse,
            u.CreatedAt)).ToList();

        return new ListeUtilisateursResult(items, total, page, taille, Math.Max(1, (int)Math.Ceiling(total / (double)taille)));
    }
}
