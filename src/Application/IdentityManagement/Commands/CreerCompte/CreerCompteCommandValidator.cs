namespace Application.IdentityManagement.Commands.CreerCompte;

using Application.IdentityManagement.Validators;
using Domain.IdentityManagement.ValueObjects;
using FluentValidation;

public sealed class CreerCompteCommandValidator : AbstractValidator<CreerCompteCommand>
{
    public CreerCompteCommandValidator()
    {
        RuleFor(x => x.Telephone).MustBeE164Telephone();

        RuleFor(x => x.Nom)
            .NotEmpty().WithMessage("Le nom est requis.")
            .MaximumLength(100).WithMessage("Le nom ne doit pas dépasser 100 caractères.");

        RuleFor(x => x.MotDePasse).MustBeStrongPassword();

        RuleFor(x => x.Role)
            .Must(r => string.IsNullOrWhiteSpace(r) || RoleConnu(r) is not null)
            .WithMessage(x => $"Rôle inconnu : {x.Role}. Valeurs possibles : Membre, Gestionnaire, Admin.");
    }

    /// <summary>The role named exactly (case ignored), else null: no numeric value nor combination.</summary>
    internal static RoleUtilisateur? RoleConnu(string? role) =>
        Enum.GetNames<RoleUtilisateur>().FirstOrDefault(n => string.Equals(n, role?.Trim(), StringComparison.OrdinalIgnoreCase))
            is { } nom ? Enum.Parse<RoleUtilisateur>(nom) : null;
}
