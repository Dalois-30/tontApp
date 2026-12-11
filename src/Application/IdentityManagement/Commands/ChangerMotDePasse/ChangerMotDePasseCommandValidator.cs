namespace Application.IdentityManagement.Commands.ChangerMotDePasse;

using Application.IdentityManagement.Validators;
using FluentValidation;

public sealed class ChangerMotDePasseCommandValidator : AbstractValidator<ChangerMotDePasseCommand>
{
    public ChangerMotDePasseCommandValidator()
    {
        RuleFor(x => x.Ancien)
            .NotEmpty().WithMessage("Le mot de passe actuel est requis.");

        RuleFor(x => x.Nouveau)
            .MustBeStrongPassword()
            .NotEqual(x => x.Ancien).WithMessage("Le nouveau mot de passe doit être différent de l'actuel.");
    }
}
