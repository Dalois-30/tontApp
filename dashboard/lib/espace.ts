/**
 * Which space opens after login: the administration for the platform Admin, the bureau's space for a
 * member who sits on a bureau (responsable or trésorier of a tontine or of a collective project), the
 * member's space for everyone else. Display routing only: the API enforces every right.
 *
 * The answer costs two API calls, so it is kept in an httpOnly cookie (set at login and password change,
 * refreshed by the middleware when absent or expired) instead of being asked on every page.
 */

const API_BASE_URL = process.env.API_URL ?? "http://localhost:8080";

export type Espace = "/admin" | "/gestionnaire" | "/membre";

/** What the API says of the caller's seats: tontines where they sit on the bureau, projects they run. */
export interface Sieges { tontinesBureau: number; projetsGeres: number }

/** Pure choice of the space from the platform role and the bureau seats. */
export function choisirEspace(role: string | null | undefined, sieges: Sieges | null): Espace {
  if (role === "Admin") return "/admin";
  if (sieges && (sieges.tontinesBureau > 0 || sieges.projetsGeres > 0)) return "/gestionnaire";
  return "/membre";
}

/** Bureau roles as the API names them (project list: "gestionnaire" for responsable or trésorier). */
const ROLES_BUREAU = new Set(["gestionnaire", "responsable", "tresorier", "trésorier"]);

/** Whether a project of the caller's list gives them a bureau seat (its role, or its list of roles). */
export function projetAvecSiege(p: unknown): boolean {
  if (!p || typeof p !== "object") return false;
  const { role, roles, mesRoles } = p as { role?: unknown; roles?: unknown; mesRoles?: unknown };
  const liste = [role, ...(Array.isArray(roles) ? roles : []), ...(Array.isArray(mesRoles) ? mesRoles : [])];
  return liste.some((r) => typeof r === "string" && ROLES_BUREAU.has(r.toLowerCase()));
}

/** Longest wait for one of the two calls: the login must not hang on a slow API. */
export const DELAI_SIEGES_MS = 3000;

async function lire<T>(chemin: string, jeton: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${chemin}`, {
    headers: { Authorization: `Bearer ${jeton}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_SIEGES_MS),
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

/**
 * The caller's bureau seats, read from the API with their token. A seat found by one call counts even when
 * the other fails; null when the API cannot tell (no token, both down, or one down and no seat found by the
 * other): the member's space then opens, which every account may use.
 */
export async function siegesDuBureau(jeton: string): Promise<Sieges | null> {
  if (!jeton) return null;
  const [tontines, projets] = await Promise.allSettled([
    lire<unknown>("/api/v1/dashboard/gestionnaire/tontines", jeton),
    lire<unknown>("/api/v1/projets", jeton),
  ]);
  const sieges: Sieges = {
    tontinesBureau: tontines.status === "fulfilled" && Array.isArray(tontines.value) ? tontines.value.length : 0,
    projetsGeres: projets.status === "fulfilled" && Array.isArray(projets.value) ? projets.value.filter(projetAvecSiege).length : 0,
  };
  if (sieges.tontinesBureau > 0 || sieges.projetsGeres > 0) return sieges;
  return tontines.status === "fulfilled" && projets.status === "fulfilled" ? sieges : null;
}

/** Space to open for this token (the Admin's is known without calling the API); `sur` false when guessed. */
export async function determinerEspace(jeton: string, role: string | null | undefined): Promise<{ espace: Espace; sur: boolean }> {
  if (role === "Admin") return { espace: "/admin", sur: true };
  const sieges = await siegesDuBureau(jeton);
  return { espace: choisirEspace(role, sieges), sur: sieges !== null };
}

/** Space to open for this token. */
export async function espaceApresConnexion(jeton: string, role: string | null | undefined): Promise<Espace> {
  return (await determinerEspace(jeton, role)).espace;
}

// ── Cookie ──────────────────────────────────────────────────────────

/** httpOnly cookie holding the computed space, bound to the account (sub) it was computed for. */
export const COOKIE_ESPACE = "espace";

/** Life of the cookie: a new bureau seat shows up at the latest after this delay (or at the next login). */
export const DUREE_COOKIE_ESPACE_S = 15 * 60;

const ESPACES: readonly Espace[] = ["/admin", "/gestionnaire", "/membre"];

export function encoderCookieEspace(sub: string, espace: Espace): string {
  return `${sub}|${espace}`;
}

/** Space kept in the cookie for this account, or null (absent, other account, altered). */
export function lireCookieEspace(valeur: string | null | undefined, sub: string): Espace | null {
  if (!valeur || !sub) return null;
  const i = valeur.lastIndexOf("|");
  if (i < 0 || valeur.slice(0, i) !== sub) return null;
  const e = valeur.slice(i + 1);
  return (ESPACES as readonly string[]).includes(e) ? (e as Espace) : null;
}

export const OPTIONS_COOKIE_ESPACE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: DUREE_COOKIE_ESPACE_S,
};

/** Puts the space in its cookie, when it is known for sure (a guess would hide a seat for the cookie's life). */
export function poserCookieEspace(
  cookies: { set: (nom: string, valeur: string, options?: typeof OPTIONS_COOKIE_ESPACE) => unknown },
  sub: string, resultat: { espace: Espace; sur: boolean },
): void {
  if (sub && resultat.sur) cookies.set(COOKIE_ESPACE, encoderCookieEspace(sub, resultat.espace), OPTIONS_COOKIE_ESPACE);
}

// ── Display ─────────────────────────────────────────────────────────

/** Whether the account sits on a bureau, from the kept space (Admin: reaches the bureau from the administration). */
export function siegeDeLEspace(espace: Espace | null): boolean {
  return espace === "/gestionnaire";
}

/** Sidebar of a page outside any space (profile): the account's own space and whether it sits on a bureau. */
export function navigationDuProfil(role: string | null | undefined, espace: Espace | null): {
  espace: "admin" | "bureau" | "membre"; siegeBureau: boolean;
} {
  if (role === "Admin") return { espace: "admin", siegeBureau: false };
  const bureau = siegeDeLEspace(espace);
  return { espace: bureau ? "bureau" : "membre", siegeBureau: bureau };
}
