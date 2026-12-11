namespace Api.Controllers;

using System.Security.Claims;
using Application.IdentityManagement.Commands.ChangerRole;
using Application.IdentityManagement.Commands.CreerCompte;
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
    /// the first login. The role defaults to Membre.
    /// </summary>
    /// <response code="201">Account created; body: its id.</response>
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
            var id = await _mediator.Send(
                new CreerCompteCommand(request.Telephone ?? "", request.Nom ?? "", request.MotDePasse ?? "", request.Role,
                    Guid.TryParse((User.FindFirst(ClaimTypes.NameIdentifier) ?? User.FindFirst("sub"))?.Value, out var adminId)
                        ? adminId : null),
                cancellationToken);
            return Created(string.Empty, new CompteCreeResponse(id));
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
            var command = new ChangerRoleCommand(utilisateurId, request.NouveauRole);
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

/// <summary>Id of the created account.</summary>
public sealed record CompteCreeResponse(Guid Id);

/// <summary>
/// Request body for changing a user's role.
/// </summary>
public sealed record ChangerRoleRequest(string NouveauRole);
