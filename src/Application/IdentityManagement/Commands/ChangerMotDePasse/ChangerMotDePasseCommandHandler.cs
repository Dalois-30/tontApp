namespace Application.IdentityManagement.Commands.ChangerMotDePasse;

using Application.Common;
using Application.IdentityManagement.Services;
using Domain.Common;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;

public sealed class ChangerMotDePasseCommandHandler : ICommandHandler<ChangerMotDePasseCommand>
{
    public const string MessageAncienIncorrect = "Mot de passe actuel incorrect";
    public const string MessageVerrouille =
        "Compte temporairement verrouillé après trop de tentatives. Réessayez dans 15 minutes.";

    private readonly IUtilisateurRepository _utilisateurRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IPasswordHasher _passwordHasher;
    private readonly IRefreshTokenService _refreshTokenService;
    private readonly ILoginAttemptService _loginAttemptService;
    private readonly IEtatSessionService _etatSession;
    private readonly ILogger<ChangerMotDePasseCommandHandler> _logger;

    public ChangerMotDePasseCommandHandler(
        IUtilisateurRepository utilisateurRepository,
        IUnitOfWork unitOfWork,
        IPasswordHasher passwordHasher,
        IRefreshTokenService refreshTokenService,
        ILoginAttemptService loginAttemptService,
        IEtatSessionService etatSession,
        ILogger<ChangerMotDePasseCommandHandler> logger)
    {
        _utilisateurRepository = utilisateurRepository;
        _unitOfWork = unitOfWork;
        _passwordHasher = passwordHasher;
        _refreshTokenService = refreshTokenService;
        _loginAttemptService = loginAttemptService;
        _etatSession = etatSession;
        _logger = logger;
    }

    public async Task Handle(ChangerMotDePasseCommand request, CancellationToken cancellationToken)
    {
        var utilisateur = await _utilisateurRepository.GetByIdAsync(
            UtilisateurId.From(request.UtilisateurId), cancellationToken);

        if (utilisateur is null || !utilisateur.EstActif)
            throw new InvalidOperationException(MessageAncienIncorrect);

        // Same lockout as the login (5 failures, 15 min): the current password cannot be guessed here either.
        var telephone = utilisateur.Telephone.Value;
        if (await _loginAttemptService.IsLockedOutAsync(telephone, cancellationToken))
        {
            _logger.LogWarning("Password change blocked for locked account {UserId}", utilisateur.Id.Value);
            throw new InvalidOperationException(MessageVerrouille);
        }

        if (!_passwordHasher.Verify(request.Ancien, utilisateur.MotDePasseHash.Value))
        {
            await _loginAttemptService.RegisterFailedAttemptAsync(telephone, cancellationToken);
            _logger.LogWarning("Password change refused for user {UserId}: wrong current password", utilisateur.Id.Value);
            throw new InvalidOperationException(MessageAncienIncorrect);
        }

        await _loginAttemptService.ResetAttemptsAsync(telephone, cancellationToken);

        utilisateur.ChangerMotDePasse(_passwordHasher.Hash(request.Nouveau));
        await _utilisateurRepository.UpdateAsync(utilisateur, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // Every session opened with the old password ends (access tokens of the previous version refused,
        // refresh tokens revoked); the clients log in again with the new one. The password is already
        // changed: a failure here is logged, not reported as a failed change.
        await SessionsTerminees.TerminerAsync(utilisateur, _etatSession, _refreshTokenService, _logger);

        _logger.LogInformation("Password changed for user {UserId}", utilisateur.Id.Value);
    }
}
