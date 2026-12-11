/**
 * Password rules and first-login routing, shared by the middleware, the routes and the forms (pure: no
 * React, no Next). The API enforces the same rules; checking them here only spares a round trip.
 */

/** Page where an account with a provisional password must choose its own. */
export const CHEMIN_CHANGEMENT = "/profil/mot-de-passe";

/** JWT claim ("true") of an account that must still change its provisional password. */
export const CLAIM_MDP_A_CHANGER = "mdp_a_changer";

/** API error code of a call refused while the password is provisional. */
export const CODE_MDP_A_CHANGER = "MOT_DE_PASSE_A_CHANGER";

export const CLAIM_ROLE = "http://schemas.microsoft.com/ws/2008/06/identity/claims/role";

/** Whether the token's claims say the provisional password must still be changed. */
export function doitChangerMotDePasse(claims: Record<string, unknown>): boolean {
  return claims[CLAIM_MDP_A_CHANGER] === "true" || claims[CLAIM_MDP_A_CHANGER] === true;
}

/** Paths still open with a provisional password (the public ones are let through before). */
export function autoriseAvantChangement(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "");
  return p === CHEMIN_CHANGEMENT || p === "/api/profil/mot-de-passe";
}

/** Space opened after login (or after the forced change), by platform role. */
export function espaceParRole(role: string | null | undefined): string {
  return role === "Admin" ? "/admin" : "/gestionnaire";
}

/** First rule the password breaks (same as the API), or null. */
export function erreurMotDePasse(motDePasse: string): string | null {
  if (motDePasse.length < 8) return "Le mot de passe doit contenir au moins 8 caractères.";
  if (!/[A-Z]/.test(motDePasse)) return "Le mot de passe doit contenir au moins une majuscule.";
  if (!/[a-z]/.test(motDePasse)) return "Le mot de passe doit contenir au moins une minuscule.";
  if (!/\d/.test(motDePasse)) return "Le mot de passe doit contenir au moins un chiffre.";
  return null;
}

export interface FormulaireMotDePasse { ancien: string; nouveau: string; confirmation: string }

/** Error to show for the change form, or null when it can be sent. */
export function erreurFormulaire({ ancien, nouveau, confirmation }: FormulaireMotDePasse): string | null {
  if (!ancien) return "Saisissez votre mot de passe actuel.";
  const regle = erreurMotDePasse(nouveau);
  if (regle) return regle;
  if (nouveau === ancien) return "Le nouveau mot de passe doit être différent de l'actuel.";
  if (nouveau !== confirmation) return "La confirmation ne correspond pas au nouveau mot de passe.";
  return null;
}
