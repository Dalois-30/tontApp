namespace Application.IdentityManagement.Validators;

using FluentValidation;

/// <summary>Password rules shared by every account path (self-registration, admin creation, change).</summary>
public static class MotDePasseValidationExtensions
{
    public static IRuleBuilderOptions<T, string> MustBeStrongPassword<T>(
        this IRuleBuilder<T, string> ruleBuilder)
    {
        return ruleBuilder
            .NotEmpty().WithMessage("Le mot de passe est requis.")
            .MinimumLength(8).WithMessage("Le mot de passe doit contenir au moins 8 caractères.")
            .Matches(@"[A-Z]").WithMessage("Le mot de passe doit contenir au moins une majuscule.")
            .Matches(@"[a-z]").WithMessage("Le mot de passe doit contenir au moins une minuscule.")
            .Matches(@"\d").WithMessage("Le mot de passe doit contenir au moins un chiffre.");
    }
}
