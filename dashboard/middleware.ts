import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import {
  autoriseAvantChangement, CHEMIN_CHANGEMENT, CODE_MDP_A_CHANGER, doitChangerMotDePasse,
} from "./lib/motDePasse";
import { COOKIE_ESPACE, determinerEspace, encoderCookieEspace, lireCookieEspace, poserCookieEspace } from "./lib/espace";

const PUBLIC_PATHS = ["/login", "/api/auth", "/_next", "/favicon.ico"];

function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow public routes
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token =
    request.cookies.get("accessToken")?.value ??
    request.headers.get("authorization")?.replace("Bearer ", "");

  if (!token) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  try {
    const secret = new TextEncoder().encode(
      process.env.JWT_SECRET ?? "CHANGE_ME_min_32_chars_secure_random_key"
    );

    const { payload } = await jwtVerify(token, secret, {
      issuer: process.env.JWT_ISSUER ?? "TontinesApp",
      audience: process.env.JWT_AUDIENCE ?? "TontinesApp",
    });

    // Provisional password (account created by the administration): nothing but the change page until
    // the user has chosen their own.
    if (doitChangerMotDePasse(payload as Record<string, unknown>) && !autoriseAvantChangement(pathname)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "Vous devez d'abord choisir votre mot de passe.", code: CODE_MDP_A_CHANGER },
          { status: 403 },
        );
      }
      return NextResponse.redirect(new URL(CHEMIN_CHANGEMENT, request.url));
    }

    const role = (payload as Record<string, unknown>)[
      "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"
    ] as string | undefined;

    // Role-based access control
    if (pathname.startsWith("/admin") && role !== "Admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // /membre is the member's space: every authenticated account (Admin included) follows there the groups it
    // takes part in; the API returns only what the caller may read.
    // /gestionnaire is the bureau's space (responsable, trésorier): the platform role does not
    // tell who sits on a bureau, so any authenticated account gets in and the API decides per tontine.

    // The member's space and the profile show the account's own space (links to the bureau's): kept in a
    // cookie, computed again here when absent or expired, and handed to this request's pages as well.
    const sub = String(payload.sub ?? "");
    let espaceCalcule: Awaited<ReturnType<typeof determinerEspace>> | null = null;
    if ((pathname === "/membre" || pathname.startsWith("/membre/") || pathname === "/profil")
      && !lireCookieEspace(request.cookies.get(COOKIE_ESPACE)?.value, sub)) {
      espaceCalcule = await determinerEspace(token, role);
      if (espaceCalcule.sur) request.cookies.set(COOKIE_ESPACE, encoderCookieEspace(sub, espaceCalcule.espace));
    }

    // Forward user info via headers for SSR components
    const response = espaceCalcule ? NextResponse.next({ request: { headers: request.headers } }) : NextResponse.next();
    if (espaceCalcule) poserCookieEspace(response.cookies, sub, espaceCalcule);
    response.headers.set("x-user-id", (payload.sub as string) ?? "");
    response.headers.set("x-user-role", role ?? "");
    response.headers.set(
      "x-user-nom",
      (payload as Record<string, unknown>)["nom"] as string ?? ""
    );
    return response;
  } catch {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
