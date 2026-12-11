namespace Application.IdentityManagement.Commands.ChangerActivation;

using Application.Common;

/// <summary>
/// An administrator activates or deactivates an account (never deleted). A deactivated account can no longer
/// log in and its sessions end. <paramref name="AdminId"/> is the acting administrator (for the logs).
/// </summary>
public sealed record ChangerActivationCommand(Guid UtilisateurId, bool Actif, Guid? AdminId = null) : ICommand;
