import { NextResponse } from "next/server";
import { decodeJwt } from "jose";
import { CLAIM_ROLE, doitChangerMotDePasse } from "./motDePasse";
import { COOKIE_ESPACE } from "./espace";

/** What the login page needs from a fresh token (display only: the API enforces every right). */
export function infosJeton(accessToken: string): { sub: string; role: string | null; doitChangerMotDePasse: boolean; telephone: string } {
  try {
    const claims = decodeJwt(accessToken) as Record<string, unknown>;
    return {
      sub: String(claims["sub"] ?? ""),
      role: (claims[CLAIM_ROLE] as string | undefined) ?? null,
      doitChangerMotDePasse: doitChangerMotDePasse(claims),
      telephone: String(claims["telephone"] ?? ""),
    };
  } catch {
    return { sub: "", role: null, doitChangerMotDePasse: false, telephone: "" };
  }
}

/** Puts the JWT pair in httpOnly cookies on the response. */
export function poserSession(response: NextResponse, accessToken: string, refreshToken: string): NextResponse {
  response.cookies.set("accessToken", accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
  });
  response.cookies.set("refreshToken", refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth",
    maxAge: 60 * 60 * 24 * 7, // 7 days
  });
  return response;
}

/** Clears the session cookies. */
export function effacerSession(response: NextResponse): NextResponse {
  response.cookies.set("accessToken", "", { maxAge: 0, path: "/" });
  response.cookies.set("refreshToken", "", { maxAge: 0, path: "/api/auth" });
  response.cookies.set(COOKIE_ESPACE, "", { maxAge: 0, path: "/" });
  return response;
}
