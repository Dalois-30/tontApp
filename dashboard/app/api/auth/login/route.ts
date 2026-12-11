import { NextRequest, NextResponse } from "next/server";
import { infosJeton, poserSession } from "@/lib/sessionCookies";
import { determinerEspace, poserCookieEspace } from "@/lib/espace";

const API_BASE_URL = process.env.API_URL ?? "http://localhost:8080";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const apiRes = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!apiRes.ok) {
      const error = await apiRes.json().catch(() => ({ error: "Identifiants invalides" }));
      return NextResponse.json(error, { status: apiRes.status });
    }

    const data = await apiRes.json();

    // Role (display only) and the space to open: the Admin's administration, the bureau's space for a member
    // who sits on a bureau, the member's space otherwise. A provisional password opens the change page first
    // (the API refuses everything else until then).
    const { sub, role, doitChangerMotDePasse } = infosJeton(data.accessToken);
    const aChanger = doitChangerMotDePasse || data.doitChangerMotDePasse === true;
    const resultat = aChanger ? null : await determinerEspace(data.accessToken, role);
    const reponse = NextResponse.json({ success: true, role, espace: resultat?.espace ?? null, doitChangerMotDePasse: aChanger });
    if (resultat) poserCookieEspace(reponse.cookies, sub, resultat);
    return poserSession(reponse, data.accessToken, data.refreshToken);
  } catch {
    return NextResponse.json(
      { error: "Erreur de connexion au serveur" },
      { status: 502 }
    );
  }
}
