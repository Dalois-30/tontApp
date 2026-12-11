namespace Application.IdentityManagement.Commands.ReinitialiserMotDePasse;

using Application.Common;
using Application.IdentityManagement.Services;
using Domain.Common;
using Domain.IdentityManagement.Repositories;
using Domain.IdentityManagement.ValueObjects;
using Microsoft.Extensions.Logging;

public sealed class ReinitialiserMotDePasseCommandHandler : ICommandHandler<ReinitialiserMotDePasseCommand, string>
{
    public const string MessageIntrouvable = "Compte introuvable.";

    private readonly IUtilisateurRepository _utilisateurRepository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IPasswordHasher _passwordHasher;
    private readonly IRefreshTokenService _refreshTokenService;
    private readonly IEtatSessionService _etatSession;
    private readonly ILoginAttemptService _loginAttemptService;
    private readonly ILogger<ReinitialiserMotDePasseCommandHandler> _logger;

    public ReinitialiserMotDePasseCommandHandler(
        IUtilisateurRepository utilisateurRepository,
        IUnitOfWork unitOfWork,
        IPasswordHasher passwordHasher,
        IRefreshTokenService refreshTokenService,
        IEtatSessionService etatSession,
        ILoginAttemptService loginAttemptService,
        ILogger<ReinitialiserMotDePasseCommandHandler> logger)
    {
        _utilisateurRepository = utilisateurRepository;
        _unitOfWork = unitOfWork;
        _passwordHasher = passwordHasher;
        _refreshTokenService = refreshTokenService;
        _etatSession = etatSession;
        _loginAttemptService = loginAttemptService;
        _logger = logger;
    }

    public async Task<string> Handle(ReinitialiserMotDePasseCommand request, CancellationToken cancellationToken)
    {
        var utilisateur = await _utilisateurRepository.GetByIdAsync(
            UtilisateurId.From(request.UtilisateurId), cancellationToken)
            ?? throw new KeyNotFoundException(MessageIntrouvable);

        var motDePasse = string.IsNullOrEmpty(request.MotDePasse) ? GenerateurMotDePasse.Generer() : request.MotDePasse;

        utilisateur.ReinitialiserMotDePasse(_passwordHasher.Hash(motDePasse));
        await _utilisateurRepository.UpdateAsync(utilisateur, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        await SessionsTerminees.TerminerAsync(utilisateur, _etatSession, _refreshTokenService, _logger);

        // A member locked out by failed attempts can use the new password at once.
        try
        {
            await _loginAttemptService.ResetAttemptsAsync(utilisateur.Telephone.Value, CancellationToken.None);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed login attempts of user {UserId} not reset", utilisateur.Id.Value);
        }

        _logger.LogInformation(
            "Password of user {UserId} reset by administrator {AdminId} ({Origine})",
            utilisateur.Id.Value, request.AdminId, string.IsNullOrEmpty(request.MotDePasse) ? "generated" : "typed");
        return motDePasse;
    }
}
