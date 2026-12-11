namespace Application.IdentityManagement.Commands.CreerCompte;

using Application.Common;
using Application.IdentityManagement.Services;
using Domain.IdentityManagement;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;

public sealed class CreerCompteCommandHandler : ICommandHandler<CreerCompteCommand, Guid>
{
    /// <summary>Message of the conflict (409): the phone number already has an account, nothing was changed.</summary>
    public const string MessageExisteDeja = "Un utilisateur avec ce numéro de téléphone existe déjà.";

    private readonly IUtilisateurRepository _utilisateurRepository;
    private readonly IPasswordHasher _passwordHasher;
    private readonly ILogger<CreerCompteCommandHandler> _logger;

    public CreerCompteCommandHandler(
        IUtilisateurRepository utilisateurRepository,
        IPasswordHasher passwordHasher,
        ILogger<CreerCompteCommandHandler> logger)
    {
        _utilisateurRepository = utilisateurRepository;
        _passwordHasher = passwordHasher;
        _logger = logger;
    }

    public async Task<Guid> Handle(CreerCompteCommand request, CancellationToken cancellationToken)
    {
        var telephoneId = TelephoneId.Create(request.Telephone);

        if (await _utilisateurRepository.ExistsByTelephoneAsync(telephoneId.Value, cancellationToken))
            throw new InvalidOperationException(MessageExisteDeja);

        var role = string.IsNullOrWhiteSpace(request.Role)
            ? RoleUtilisateur.Membre
            : CreerCompteCommandValidator.RoleConnu(request.Role)
                ?? throw new ArgumentException($"Rôle inconnu : {request.Role}.");

        var utilisateur = Utilisateur.Create(
            telephoneId.Value,
            request.Nom.Trim(),
            _passwordHasher.Hash(request.MotDePasse),
            role,
            doitChangerMotDePasse: true);

        // Same number created concurrently: a conflict (409), not a failure.
        if (!await _utilisateurRepository.AjouterSiTelephoneLibreAsync(utilisateur, cancellationToken))
            throw new InvalidOperationException(MessageExisteDeja);

        _logger.LogInformation(
            "Account {UserId} created by administrator {AdminId} with role {Role}",
            utilisateur.Id.Value, request.CreeParId, role);
        return utilisateur.Id.Value;
    }
}
