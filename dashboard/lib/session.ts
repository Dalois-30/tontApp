import { cookies } from "next/headers";
import { decodeJwt } from "jose";
import { doitChangerMotDePasse } from "./motDePasse";
import { COOKIE_ESPACE, lireCookieEspace, type Espace } from "./espace";

export interface Session { id: string; nom: string; role: string; telephone: string; doitChangerMotDePasse: boolean }

/** Display-only identity read from the JWT cookie (the middleware has already verified it). */
export async function getSession(): Promise<Session> {
  const token = (await cookies()).get("accessToken")?.value;
  const vide: Session = { id: "", nom: "", role: "", telephone: "", doitChangerMotDePasse: false };
  if (!token) return vide;
  try {
    const p = decodeJwt(token) as Record<string, unknown>;
    return {
      id: String(p["sub"] ?? ""),
      nom: String(p["nom"] ?? ""),
      role: String(p["http://schemas.microsoft.com/ws/2008/06/identity/claims/role"] ?? ""),
      telephone: String(p["telephone"] ?? ""),
      doitChangerMotDePasse: doitChangerMotDePasse(p),
    };
  } catch {
    return vide;
  }
}

/** The JWT of the session cookie (empty when absent), for server-side calls to the API. */
export async function getJeton(): Promise<string> {
  return (await cookies()).get("accessToken")?.value ?? "";
}

/**
 * The account's space kept by the middleware in its cookie (lib/espace.ts), or null when unknown (API down
 * at the last check): the pages then show the member's space, open to every account.
 */
export async function getEspace(): Promise<Espace | null> {
  const [session, jar] = [await getSession(), await cookies()];
  return lireCookieEspace(jar.get(COOKIE_ESPACE)?.value, session.id);
}
