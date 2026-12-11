namespace Application.IdentityManagement.Commands.ChangerRole;

using Application.Common;
using Application.IdentityManagement.Commands.ChangerActivation;
using Application.IdentityManagement.Services;
using Domain.Common;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;

public sealed class ChangerRoleCommandHandler : ICommandHandler<ChangerRoleCommand>
{
    private readonly IUtilisateurRepository _utilisateurRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IRefreshTokenService _refreshTokenService;
    private readonly IEtatSessionService _etatSession;
    private readonly ILogger<ChangerRoleCommandHandler> _logger;

    public ChangerRoleCommandHandler(
        IUtilisateurRepository utilisateurRepository,
        IUnitOfWork unitOfWork,
        IRefreshTokenService refreshTokenService,
        IEtatSessionService etatSession,
        ILogger<ChangerRoleCommandHandler> logger)
    {
        _refreshTokenService = refreshTokenService;
        _etatSession = etatSession;
        _utilisateurRepository = utilisateurRepository;
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    public async Task Handle(ChangerRoleCommand request, CancellationToken cancellationToken)
    {
        var utilisateur = await _utilisateurRepository.GetByIdAsync(
            UtilisateurId.From(request.UtilisateurId), cancellationToken)
            ?? throw new InvalidOperationException($"Utilisateur {request.UtilisateurId} not found.");

        if (!Enum.TryParse<RoleUtilisateur>(request.NouveauRole, ignoreCase: true, out var role))
            throw new InvalidOperationException($"Rôle invalide : {request.NouveauRole}. Valeurs valides : Membre, Gestionnaire, Admin.");

        // The platform must keep at least one active administrator.
        if (role != RoleUtilisateur.Admin
            && utilisateur.Role == RoleUtilisateur.Admin
            && utilisateur.EstActif
            && await _utilisateurRepository.CompterAdminsActifsAsync(cancellationToken) <= 1)
        {
            _logger.LogWarning(
                "Demotion of the last active administrator {UserId} refused (requested by {AdminId})",
                utilisateur.Id.Value, request.AdminId);
            throw new InvalidOperationException(ChangerActivationCommandHandler.MessageDernierAdmin);
        }

        var ancien = utilisateur.Role;
        if (ancien == role)
            return;
        utilisateur.ChangerRole(role);
        await _utilisateurRepository.UpdateAsync(utilisateur, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // The access tokens carry the role: every session ends, the account logs in again with the new one.
        await SessionsTerminees.TerminerAsync(utilisateur, _etatSession, _refreshTokenService, _logger);

        _logger.LogInformation(
            "Role of user {UserId} changed from {Ancien} to {Nouveau} by administrator {AdminId}",
            utilisateur.Id.Value, ancien, role, request.AdminId);
    }
}
