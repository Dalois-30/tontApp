namespace Application.IdentityManagement.Commands.InscrireUtilisateur;

using Application.IdentityManagement.Validators;
using FluentValidation;

public sealed class InscrireUtilisateurCommandValidator : AbstractValidator<InscrireUtilisateurCommand>
{
    public InscrireUtilisateurCommandValidator()
    {
        RuleFor(x => x.Telephone).MustBeE164Telephone();

        RuleFor(x => x.Nom)
            .NotEmpty().WithMessage("Le nom est requis.")
            .MaximumLength(100).WithMessage("Le nom ne doit pas dépasser 100 caractères.");

        RuleFor(x => x.MotDePasse).MustBeStrongPassword();
    }
}
