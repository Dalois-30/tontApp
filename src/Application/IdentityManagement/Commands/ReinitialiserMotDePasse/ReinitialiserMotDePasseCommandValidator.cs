namespace Application.IdentityManagement.Commands.ReinitialiserMotDePasse;

using Application.IdentityManagement.Validators;
using FluentValidation;

public sealed class ReinitialiserMotDePasseCommandValidator : AbstractValidator<ReinitialiserMotDePasseCommand>
{
    public ReinitialiserMotDePasseCommandValidator()
    {
        // Empty: the API generates one. Typed: same rules as every password.
        When(x => !string.IsNullOrEmpty(x.MotDePasse), () =>
            RuleFor(x => x.MotDePasse!).MustBeStrongPassword());
    }
}
