import { NextRequest, NextResponse } from "next/server";
import { proxyToApi } from "@/lib/proxy";
import { effacerSession, infosJeton, poserSession } from "@/lib/sessionCookies";
import { determinerEspace, poserCookieEspace } from "@/lib/espace";

const API_BASE_URL = process.env.API_URL ?? "http://localhost:8080";

/**
 * Changes the signed-in user's password (current + new). The API revokes the sessions on success, so the
 * route logs in again with the new password and replaces the cookies: the user carries on without retyping
 * it. Answers { success, role, espace } (200), or the API's error with its status.
 */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.ancien !== "string" || typeof body.nouveau !== "string") {
    return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  }

  const res = await proxyToApi(request, "/api/v1/auth/mot-de-passe", {
    method: "PUT",
    body: { ancien: body.ancien, nouveau: body.nouveau },
  });
  if (res.status !== 204) return res;

  const { telephone } = infosJeton(request.cookies.get("accessToken")?.value ?? "");
  try {
    const login = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ telephone, motDePasse: body.nouveau }),
    });
    if (!login.ok) throw new Error(String(login.status));
    const data = await login.json();
    const { sub, role } = infosJeton(data.accessToken);
    const resultat = await determinerEspace(data.accessToken, role);
    const reponse = NextResponse.json({ success: true, role, espace: resultat.espace });
    poserCookieEspace(reponse.cookies, sub, resultat);
    return poserSession(reponse, data.accessToken, data.refreshToken);
  } catch {
    // Password changed but no new session: log in again by hand.
    return effacerSession(NextResponse.json({ success: true, reconnexion: true }));
  }
}
