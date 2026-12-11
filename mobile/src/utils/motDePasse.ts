/**
 * Password rules and the provisional-password flag, with no React Native dependency (unit-tested).
 * The API enforces the same rules; checking them here only spares a round trip on 3G.
 */

/** API error code of a call refused while the password is provisional. */
export const CODE_MDP_A_CHANGER = 'MOT_DE_PASSE_A_CHANGER';

/** First rule the password breaks (same as the API), or null. */
export function erreurMotDePasse(motDePasse: string): string | null {
  if (motDePasse.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (!/[A-Z]/.test(motDePasse)) return 'Le mot de passe doit contenir au moins une majuscule.';
  if (!/[a-z]/.test(motDePasse)) return 'Le mot de passe doit contenir au moins une minuscule.';
  if (!/\d/.test(motDePasse)) return 'Le mot de passe doit contenir au moins un chiffre.';
  return null;
}

export interface FormulaireMotDePasse {
  ancien: string;
  nouveau: string;
  confirmation: string;
}

/** Errors per field of the change form (empty object when it can be sent). */
export function erreursFormulaire({
  ancien,
  nouveau,
  confirmation,
}: FormulaireMotDePasse): Partial<Record<keyof FormulaireMotDePasse, string>> {
  const erreurs: Partial<Record<keyof FormulaireMotDePasse, string>> = {};
  if (!ancien) erreurs.ancien = 'Saisissez votre mot de passe actuel.';
  const regle = erreurMotDePasse(nouveau);
  if (regle) erreurs.nouveau = regle;
  else if (nouveau === ancien) erreurs.nouveau = "Le nouveau mot de passe doit être différent de l'actuel.";
  if (!erreurs.nouveau && nouveau !== confirmation) {
    erreurs.confirmation = 'La confirmation ne correspond pas au nouveau mot de passe.';
  }
  return erreurs;
}

/** Claims of a JWT (UTF-8, base64url), or an empty object when it cannot be read. */
export function claimsDuJeton(token: string | null | undefined): Record<string, unknown> {
  if (!token) return {};
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '='));
    const utf8 = decodeURIComponent(
      Array.from(bin, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
    );
    const claims: unknown = JSON.parse(utf8);
    return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Whether the access token belongs to an account that must still change its provisional password. */
export function doitChangerMotDePasse(token: string | null | undefined): boolean {
  return claimsDuJeton(token).mdp_a_changer === 'true';
}

/** Whether an API error response is the refusal of a call made with a provisional password. */
export function estRefusMotDePasseAChanger(status: number | undefined, data: unknown): boolean {
  return status === 403 && !!data && typeof data === 'object'
    && (data as { code?: unknown }).code === CODE_MDP_A_CHANGER;
}
