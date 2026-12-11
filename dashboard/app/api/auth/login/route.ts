import { NextRequest, NextResponse } from "next/server";
import { infosJeton, poserSession } from "@/lib/sessionCookies";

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

    // Role (display only) so the page can open the right space; a provisional password opens the change page.
    const { role, doitChangerMotDePasse } = infosJeton(data.accessToken);
    return poserSession(
      NextResponse.json({ success: true, role, doitChangerMotDePasse: doitChangerMotDePasse || data.doitChangerMotDePasse === true }),
      data.accessToken,
      data.refreshToken,
    );
  } catch {
    return NextResponse.json(
      { error: "Erreur de connexion au serveur" },
      { status: 502 }
    );
  }
}
