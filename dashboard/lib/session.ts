import { cookies } from "next/headers";
import { decodeJwt } from "jose";
import { doitChangerMotDePasse } from "./motDePasse";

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
