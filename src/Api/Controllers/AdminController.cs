namespace Api.Controllers;

using System.Security.Claims;
using Application.IdentityManagement.Commands.ChangerActivation;
using Application.IdentityManagement.Commands.ChangerRole;
using Application.IdentityManagement.Commands.CreerCompte;
using Application.IdentityManagement.Commands.ReinitialiserMotDePasse;
using Application.IdentityManagement.Queries.ListerUtilisateurs;
using Application.NotificationManagement.Queries.GetNotificationStats;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;

/// <summary>
/// Administration endpoints (Admin only).
/// </summary>
[ApiController]
[Route("api/v1/admin")]
[Produces("application/json")]
[Authorize(Roles = "Admin")]
public class AdminController : ControllerBase
{
    private readonly IMediator _mediator;

    public AdminController(IMediator mediator)
    {
        _mediator = mediator;
    }

    /// <summary>
    /// Create an account without OTP: active at once, with a provisional password its owner must change at
    /// the first login (generated when none is given). The role defaults to Membre.
    /// </summary>
    /// <response code="201">Account created; body: its id, plus the password when it was generated.</response>
    /// <response code="400">Invalid phone, name, password or unknown role.</response>
    /// <response code="409">The phone number already has an account (nothing changed).</response>
    [HttpPost("utilisateurs")]
    [ProducesResponseType(typeof(CompteCreeResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreerCompte(
        [FromBody] CreerCompteRequest request,
        CancellationToken cancellationToken)
    {
        try
        {
            var cree = await _mediator.Send(
                new CreerCompteCommand(request.Telephone ?? "", request.Nom ?? "", request.MotDePasse, request.Role, AdminId()),
                cancellationToken);
            return Created(string.Empty, new CompteCreeResponse(cree.Id, cree.MotDePasseGenere));
        }
        catch (ValidationException ex)
        {
            return BadRequest(new { error = string.Join(" ", ex.Errors.Select(e => e.ErrorMessage).Distinct()) });
        }
        catch (InvalidOperationException ex) when (ex.Message == CreerCompteCommandHandler.MessageExisteDeja)
        {
            return Conflict(new { error = ex.Message });
        }
    }

    /// <summary>
    /// The accounts of the platform, by name: one page, optionally filtered by part of the name or of the phone
    /// number. Never any password.
    /// </summary>
    /// <response code="200">One page of accounts.</response>
    [HttpGet("utilisateurs")]
    [ProducesResponseType(typeof(ListeUtilisateursResult), StatusCodes.Status200OK)]
    public async Task<IActionResult> ListerUtilisateurs(
        [FromQuery] string? recherche,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        return Ok(await _mediator.Send(new ListerUtilisateursQuery(recherche, page, pageSize), cancellationToken));
    }

    /// <summary>
    /// Give an account a new provisional password: the one typed, or one generated when none is given. The
    /// owner must change it at the next login, and every session of the account ends. The password is in the
    /// response only, to show once to the administrator; it is never logged.
    /// </summary>
    /// <response code="200">Body: the provisional password.</response>
    /// <response code="400">The typed password breaks the rules.</response>
    /// <response code="404">Unknown account.</response>
    [HttpPost("utilisateurs/{utilisateurId:guid}/reinitialiser-mot-de-passe")]
    [ProducesResponseType(typeof(MotDePasseProvisoireResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ReinitialiserMotDePasse(
        Guid utilisateurId,
        [FromBody] ReinitialiserMotDePasseRequest? request,
        CancellationToken cancellationToken)
    {
        try
        {
            var motDePasse = await _mediator.Send(
                new ReinitialiserMotDePasseCommand(utilisateurId, request?.MotDePasse, AdminId()), cancellationToken);
            return Ok(new MotDePasseProvisoireResponse(motDePasse));
        }
        catch (ValidationException ex)
        {
            return BadRequest(new { error = string.Join(" ", ex.Errors.Select(e => e.ErrorMessage).Distinct()) });
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
        }
    }

    /// <summary>
    /// Activate or deactivate an account (accounts are never deleted). A deactivated account can no longer log
    /// in and its sessions end.
    /// </summary>
    /// <response code="204">Done (also when already in that state).</response>
    /// <response code="400">Deactivating the last active administrator.</response>
    /// <response code="404">Unknown account.</response>
    [HttpPut("utilisateurs/{utilisateurId:guid}/actif")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ChangerActivation(
        Guid utilisateurId,
        [FromBody] ChangerActivationRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Actif is not { } actif)
            return BadRequest(new { error = "Indiquez si le compte doit être actif (actif : true ou false)." });
        try
        {
            await _mediator.Send(new ChangerActivationCommand(utilisateurId, actif, AdminId()), cancellationToken);
            return NoContent();
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
        }
        catch (InvalidOperationException ex) when (ex.Message == ChangerActivationCommandHandler.MessageDernierAdmin)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    /// <summary>
    /// Change the role of a user (promote/demote).
    /// </summary>
    /// <param name="utilisateurId">The user ID.</param>
    /// <param name="request">New role details.</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>No content on success.</returns>
    /// <response code="204">Role changed successfully.</response>
    /// <response code="400">Invalid role or business error.</response>
    /// <response code="404">User not found.</response>
    [HttpPut("utilisateurs/{utilisateurId:guid}/role")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ChangerRole(
        Guid utilisateurId,
        [FromBody] ChangerRoleRequest request,
        CancellationToken cancellationToken)
    {
        try
        {
            var command = new ChangerRoleCommand(utilisateurId, request.NouveauRole, AdminId());
            await _mediator.Send(command, cancellationToken);
            return NoContent();
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("not found"))
        {
            return NotFound(new { error = ex.Message });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    /// <summary>The acting administrator (sub claim of the token), for the logs.</summary>
    private Guid? AdminId() =>
        Guid.TryParse((User.FindFirst(ClaimTypes.NameIdentifier) ?? User.FindFirst("sub"))?.Value, out var id) ? id : null;

    // ── GET /api/v1/admin/notifications/stats ──────────────────────
    /// <summary>
    /// Get notification statistics (total sent, failed, pending, by type).
    /// </summary>
    [HttpGet("notifications/stats")]
    [ProducesResponseType(typeof(NotificationStatsDto), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetNotificationStats(CancellationToken cancellationToken)
    {
        var query = new GetNotificationStatsQuery();
        var stats = await _mediator.Send(query, cancellationToken);
        return Ok(stats);
    }
}

/// <summary>Request body for creating an account (role optional: Membre, Gestionnaire or Admin).</summary>
public sealed record CreerCompteRequest(string? Telephone, string? Nom, string? MotDePasse, string? Role)
{
    /// <summary>Never prints the password.</summary>
    public override string ToString() => $"CreerCompteRequest {{ Telephone = {Telephone}, Nom = {Nom}, Role = {Role} }}";
}

/// <summary>Id of the created account, and its provisional password only when the API generated it.</summary>
public sealed record CompteCreeResponse(
    Guid Id,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string? MotDePasse)
{
    /// <summary>Never prints the password.</summary>
    public override string ToString() => $"CompteCreeResponse {{ Id = {Id} }}";
}

/// <summary>Request body of a password reset: the provisional password, or none to have one generated.</summary>
public sealed record ReinitialiserMotDePasseRequest(string? MotDePasse)
{
    /// <summary>Never prints the password.</summary>
    public override string ToString() => "ReinitialiserMotDePasseRequest { }";
}

/// <summary>The provisional password, shown once to the administrator.</summary>
public sealed record MotDePasseProvisoireResponse(string MotDePasse)
{
    /// <summary>Never prints the password.</summary>
    public override string ToString() => "MotDePasseProvisoireResponse { }";
}

/// <summary>Request body for activating (true) or deactivating (false) an account.</summary>
public sealed record ChangerActivationRequest(bool? Actif);

/// <summary>
/// Request body for changing a user's role.
/// </summary>
public sealed record ChangerRoleRequest(string NouveauRole);
