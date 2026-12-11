import { SignJWT } from "jose";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  autoriseAvantChangement, CHEMIN_CHANGEMENT, doitChangerMotDePasse, erreurFormulaire, erreurMotDePasse, espaceParRole,
} from "./motDePasse";
import { infosJeton } from "./sessionCookies";
import { PUT } from "@/app/api/profil/mot-de-passe/route";
import { POST as login } from "@/app/api/auth/login/route";
import { middleware } from "@/middleware";

const SECRET = "CHANGE_ME_min_32_chars_secure_random_key";
const jeton = (claims: Record<string, unknown>) =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuer("TontinesApp").setAudience("TontinesApp")
    .setExpirationTime("1h").sign(new TextEncoder().encode(SECRET));
const ROLE = "http://schemas.microsoft.com/ws/2008/06/identity/claims/role";

describe("règles du mot de passe (comme l’API)", () => {
  it.each([
    ["abc", "au moins 8 caractères"],
    ["sansmajuscule1", "une majuscule"],
    ["SANSMINUSCULE1", "une minuscule"],
    ["SansChiffre", "un chiffre"],
  ])("« %s » refusé : %s", (mdp, attendu) => {
    expect(erreurMotDePasse(mdp)).toContain(attendu);
  });
  it("mot de passe conforme accepté", () => expect(erreurMotDePasse("Lumiere2026")).toBeNull());
});

describe("formulaire de changement", () => {
  const ok = { ancien: "Provisoire1", nouveau: "Lumiere2026", confirmation: "Lumiere2026" };
  it("complet et conforme : rien à signaler", () => expect(erreurFormulaire(ok)).toBeNull());
  it("mot de passe actuel manquant", () => expect(erreurFormulaire({ ...ok, ancien: "" })).toContain("actuel"));
  it("nouveau faible", () => expect(erreurFormulaire({ ...ok, nouveau: "abc", confirmation: "abc" })).toContain("8 caractères"));
  it("nouveau identique à l’actuel", () =>
    expect(erreurFormulaire({ ancien: "Lumiere2026", nouveau: "Lumiere2026", confirmation: "Lumiere2026" })).toContain("différent"));
  it("confirmation différente", () => expect(erreurFormulaire({ ...ok, confirmation: "Lumiere2027" })).toContain("confirmation"));
});

describe("première connexion", () => {
  it("drapeau lu dans le jeton", () => {
    expect(doitChangerMotDePasse({ mdp_a_changer: "true" })).toBe(true);
    expect(doitChangerMotDePasse({})).toBe(false);
  });
  it("seuls la page et la route du changement restent ouvertes", () => {
    expect(autoriseAvantChangement(CHEMIN_CHANGEMENT)).toBe(true);
    expect(autoriseAvantChangement("/api/profil/mot-de-passe")).toBe(true);
    for (const p of ["/admin", "/gestionnaire", "/profil", "/api/paiements"]) expect(autoriseAvantChangement(p)).toBe(false);
  });
  it("espace par rôle", () => {
    expect(espaceParRole("Admin")).toBe("/admin");
    expect(espaceParRole("Membre")).toBe("/gestionnaire");
  });

  const req = async (chemin: string, claims: Record<string, unknown>) =>
    new NextRequest(`http://localhost:3000${chemin}`, { headers: { cookie: `accessToken=${await jeton(claims)}` } });

  it("middleware : une page est redirigée vers le changement", async () => {
    const res = await middleware(await req("/gestionnaire", { sub: "u", mdp_a_changer: "true", [ROLE]: "Membre" }));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe(CHEMIN_CHANGEMENT);
  });
  it("middleware : une route API est refusée (403 MOT_DE_PASSE_A_CHANGER)", async () => {
    const res = await middleware(await req("/api/paiements", { sub: "u", mdp_a_changer: "true" }));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("MOT_DE_PASSE_A_CHANGER");
  });
  it("middleware : la page du changement reste ouverte", async () => {
    const res = await middleware(await req(CHEMIN_CHANGEMENT, { sub: "u", mdp_a_changer: "true" }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });
  it("middleware : sans drapeau, l’admin arrive sur /admin", async () => {
    const res = await middleware(await req("/admin", { sub: "u", [ROLE]: "Admin" }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });
});

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn<Fetch>>;
beforeEach(() => { fetchMock = vi.fn<Fetch>(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

const put = async (body: unknown, claims: Record<string, unknown> = { telephone: "+237670000003" }) =>
  PUT(new NextRequest("http://localhost:3000/api/profil/mot-de-passe", {
    method: "PUT", headers: { cookie: `accessToken=${await jeton(claims)}` }, body: JSON.stringify(body),
  }));

describe("route /api/profil/mot-de-passe", () => {
  it("corps invalide : 400 sans appeler l’API", async () => {
    const res = await put({ ancien: "x" });
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("changement accepté : reconnexion avec le nouveau mot de passe et nouveaux cookies", async () => {
    const nouveauJeton = await jeton({ [ROLE]: "Gestionnaire" });
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ accessToken: nouveauJeton, refreshToken: "r2" }));

    const res = await put({ ancien: "Provisoire1", nouveau: "Lumiere2026" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, role: "Gestionnaire" });
    const [, loginInit] = fetchMock.mock.calls[1];
    expect(JSON.parse(String(loginInit?.body))).toEqual({ telephone: "+237670000003", motDePasse: "Lumiere2026" });
    expect(res.cookies.get("accessToken")?.value).toBe(nouveauJeton);
    expect(res.cookies.get("refreshToken")?.value).toBe("r2");
  });

  it("ancien faux : l’erreur de l’API est relayée (400)", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Mot de passe actuel incorrect" }, { status: 400 }));
    const res = await put({ ancien: "Faux", nouveau: "Lumiere2026" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Mot de passe actuel incorrect" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reconnexion impossible : session effacée, l’utilisateur se reconnecte", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ error: "x" }, { status: 401 }));
    const res = await put({ ancien: "Provisoire1", nouveau: "Lumiere2026" });
    expect(await res.json()).toEqual({ success: true, reconnexion: true });
    expect(res.cookies.get("accessToken")?.value).toBe("");
  });
});

describe("route /api/auth/login", () => {
  it("indique le mot de passe provisoire à changer", async () => {
    const accessToken = await jeton({ [ROLE]: "Membre", mdp_a_changer: "true" });
    fetchMock.mockResolvedValueOnce(Response.json({ accessToken, refreshToken: "r", doitChangerMotDePasse: true }));
    const res = await login(new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST", body: JSON.stringify({ telephone: "+237670000003", motDePasse: "Provisoire1" }),
    }));
    expect(await res.json()).toEqual({ success: true, role: "Membre", doitChangerMotDePasse: true });
    expect(infosJeton(accessToken).doitChangerMotDePasse).toBe(true);
  });
});
