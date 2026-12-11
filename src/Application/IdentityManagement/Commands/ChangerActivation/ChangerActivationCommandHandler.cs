namespace Application.IdentityManagement.Commands.ChangerActivation;

using Application.Common;
using Application.IdentityManagement.Commands.ReinitialiserMotDePasse;
using Application.IdentityManagement.Services;
using Domain.Common;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;

public sealed class ChangerActivationCommandHandler : ICommandHandler<ChangerActivationCommand>
{
    /// <summary>Refusal (400): the platform would be left without any active administrator.</summary>
    public const string MessageDernierAdmin =
        "Impossible : c'est le dernier administrateur actif de la plateforme.";

    private readonly IUtilisateurRepository _utilisateurRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IRefreshTokenService _refreshTokenService;
    private readonly IEtatSessionService _etatSession;
    private readonly ILogger<ChangerActivationCommandHandler> _logger;

    public ChangerActivationCommandHandler(
        IUtilisateurRepository utilisateurRepository,
        IUnitOfWork unitOfWork,
        IRefreshTokenService refreshTokenService,
        IEtatSessionService etatSession,
        ILogger<ChangerActivationCommandHandler> logger)
    {
        _utilisateurRepository = utilisateurRepository;
        _unitOfWork = unitOfWork;
        _refreshTokenService = refreshTokenService;
        _etatSession = etatSession;
        _logger = logger;
    }

    public async Task Handle(ChangerActivationCommand request, CancellationToken cancellationToken)
    {
        var utilisateur = await _utilisateurRepository.GetByIdAsync(
            UtilisateurId.From(request.UtilisateurId), cancellationToken)
            ?? throw new KeyNotFoundException(ReinitialiserMotDePasseCommandHandler.MessageIntrouvable);

        if (utilisateur.EstActif == request.Actif)
            return;

        if (!request.Actif
            && utilisateur.Role == RoleUtilisateur.Admin
            && await _utilisateurRepository.CompterAdminsActifsAsync(cancellationToken) <= 1)
        {
            _logger.LogWarning(
                "Deactivation of the last active administrator {UserId} refused (requested by {AdminId})",
                utilisateur.Id.Value, request.AdminId);
            throw new InvalidOperationException(MessageDernierAdmin);
        }

        if (request.Actif)
            utilisateur.Activer();
        else
            utilisateur.Desactiver();
        await _utilisateurRepository.UpdateAsync(utilisateur, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        await SessionsTerminees.TerminerAsync(utilisateur, _etatSession, _refreshTokenService, _logger, revoquer: !request.Actif);

        _logger.LogInformation(
            "User {UserId} {Action} by administrator {AdminId}",
            utilisateur.Id.Value, request.Actif ? "activated" : "deactivated", request.AdminId);
    }
}
