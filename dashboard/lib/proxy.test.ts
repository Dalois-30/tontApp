import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pagingQuery, proxyToApi } from "./proxy";
import * as adminAlertes from "@/app/api/admin/alertes/route";
import * as adminProjets from "@/app/api/admin/projets/route";
import * as adminTontines from "@/app/api/admin/tontines/route";
import * as adminUtilisateurs from "@/app/api/admin/utilisateurs/route";
import * as adminUtilisateurAction from "@/app/api/admin/utilisateurs/[id]/[action]/route";
import * as audit from "@/app/api/audit/route";
import * as bureauTontines from "@/app/api/bureau/tontines/route";
import * as paiements from "@/app/api/paiements/route";
import * as profilMotDePasse from "@/app/api/profil/mot-de-passe/route";
import * as projets from "@/app/api/projets/[[...path]]/route";
import * as relancer from "@/app/api/relancer/route";
import * as tontine from "@/app/api/tontine/route";
import * as decisionMembre from "@/app/api/tontines/[id]/membres/[membreId]/[decision]/route";
import * as regles from "@/app/api/tontines/[id]/regles/route";
import * as versementAction from "@/app/api/versements/[id]/[action]/route";
import * as versementManuel from "@/app/api/versements/manuel/route";
import * as membreTontines from "@/app/api/membre/tontines/[[...path]]/route";
import * as membreVersements from "@/app/api/membre/versements/route";

const ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
const ID2 = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const requete = (query: string, jeton: string | null = "jeton", init: { method?: string; body?: unknown } = {}) =>
  new NextRequest(`http://localhost:3000/api/x${query}`, {
    method: init.method ?? "GET",
    headers: jeton ? { cookie: `accessToken=${jeton}` } : {},
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });

describe("pagingQuery", () => {
  it("page et taille par défaut", () => {
    expect(pagingQuery(requete(""))).toBe("page=1&pageSize=20");
  });
  it("transmet un tontineId valide", () => {
    expect(pagingQuery(requete(`?page=2&pageSize=50&tontineId=${ID}`))).toBe(`page=2&pageSize=50&tontineId=${ID}`);
  });
  it("écarte un tontineId malformé", () => {
    expect(pagingQuery(requete("?tontineId=abc&evil=1"))).toBe("page=1&pageSize=20");
    expect(pagingQuery(requete(`?tontineId=${ID}%26pageSize%3D1000`))).toBe("page=1&pageSize=20");
  });
  it("borne la taille à 100", () => {
    expect(pagingQuery(requete("?page=3&pageSize=5000"))).toBe("page=3&pageSize=100");
  });
  it("décimales arrondies à l’entier inférieur", () => {
    expect(pagingQuery(requete("?page=2.5&pageSize=10.9"))).toBe("page=2&pageSize=10");
  });
  it("notation exponentielle lue comme un nombre", () => {
    expect(pagingQuery(requete("?page=1e3&pageSize=1e3"))).toBe("page=1000&pageSize=100");
  });
  it("valeur négative, nulle, < 1, vide, non numérique ou infinie : valeur par défaut", () => {
    for (const v of ["-5", "0", "0.5", "", "abc", "Infinity", "-Infinity", "NaN"]) {
      expect(pagingQuery(requete(`?page=${v}&pageSize=${v}`)), `valeur « ${v} »`).toBe("page=1&pageSize=20");
    }
  });
});

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn<Fetch>>;
beforeEach(() => {
  fetchMock = vi.fn<Fetch>(async () => Response.json({ items: [] }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

/** Path + query and Authorization header of the single API call. */
const appel = () => {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  const u = new URL(url);
  return { chemin: u.pathname + u.search, auth: new Headers(init?.headers).get("Authorization") };
};

/** Every route that needs the session, with a valid call (so that only the token is missing). */
const ROUTES: { fichier: string; appeler: (jeton: string | null) => Promise<Response>; chemin: string }[] = [
  { fichier: "admin/alertes", appeler: (j) => adminAlertes.GET(requete("", j)), chemin: "/api/v1/dashboard/admin/alertes?page=1&pageSize=20" },
  { fichier: "admin/projets", appeler: (j) => adminProjets.GET(requete("", j)), chemin: "/api/v1/dashboard/admin/projets?page=1&pageSize=20" },
  { fichier: "admin/tontines", appeler: (j) => adminTontines.GET(requete("", j)), chemin: "/api/v1/dashboard/admin/tontines?page=1&pageSize=20" },
  {
    fichier: "admin/utilisateurs",
    appeler: (j) => adminUtilisateurs.GET(requete("", j)),
    chemin: "/api/v1/admin/utilisateurs?page=1&pageSize=20",
  },
  {
    fichier: "admin/utilisateurs/[id]/[action]",
    appeler: (j) => adminUtilisateurAction.PUT(requete("", j, { method: "PUT", body: { actif: false } }), params({ id: ID, action: "actif" })),
    chemin: `/api/v1/admin/utilisateurs/${ID}/actif`,
  },
  { fichier: "audit", appeler: (j) => audit.GET(requete("", j)), chemin: "/api/v1/dashboard/gestionnaire/audit?page=1&pageSize=20" },
  { fichier: "bureau/tontines", appeler: (j) => bureauTontines.GET(requete("", j)), chemin: "/api/v1/dashboard/gestionnaire/tontines" },
  { fichier: "paiements", appeler: (j) => paiements.GET(requete("", j)), chemin: "/api/v1/dashboard/gestionnaire/versements?page=1&pageSize=20" },
  {
    fichier: "profil/mot-de-passe",
    appeler: (j) => profilMotDePasse.PUT(requete("", j, { method: "PUT", body: { ancien: "Provisoire1", nouveau: "Nouveau2026" } })),
    chemin: "/api/v1/auth/mot-de-passe",
  },
  {
    fichier: "membre/tontines/[[...path]]",
    appeler: (j) => membreTontines.GET(requete("", j), params({ path: [ID, "details"] })),
    chemin: `/api/v1/tontines/${ID}/details`,
  },
  { fichier: "membre/versements", appeler: (j) => membreVersements.GET(requete(`?tontineId=${ID}`, j)), chemin: `/api/v1/membres/moi/versements?tontineId=${ID}` },
  { fichier: "projets/[[...path]]", appeler: (j) => projets.GET(requete("", j), params({ path: [ID] })), chemin: `/api/v1/projets/${ID}` },
  {
    fichier: "relancer",
    appeler: (j) => relancer.POST(requete("", j, { method: "POST", body: { tontineId: ID, membreId: ID2 } })),
    chemin: `/api/v1/tontines/${ID}/members/${ID2}/relancer`,
  },
  { fichier: "tontine", appeler: (j) => tontine.GET(requete("", j)), chemin: "/api/v1/dashboard/gestionnaire/tontine" },
  {
    fichier: "tontines/[id]/membres/[membreId]/[decision]",
    appeler: (j) => decisionMembre.POST(requete("", j, { method: "POST" }), params({ id: ID, membreId: ID2, decision: "accepter" })),
    chemin: `/api/v1/tontines/${ID}/membres/${ID2}/accepter`,
  },
  {
    fichier: "tontines/[id]/regles",
    appeler: (j) => regles.PUT(requete("", j, { method: "PUT", body: { adhesionEnCours: "Bloquer" } }), params({ id: ID })),
    chemin: `/api/v1/tontines/${ID}/regles`,
  },
  {
    fichier: "versements/[id]/[action]",
    appeler: (j) => versementAction.POST(requete("", j, { method: "POST", body: {} }), params({ id: ID, action: "valider" })),
    chemin: `/api/v1/versements/${ID}/valider`,
  },
  {
    fichier: "versements/manuel",
    appeler: (j) => versementManuel.POST(requete("", j, { method: "POST", body: { tontineId: ID, tourId: ID2, membreId: ID, montant: 5000 } })),
    chemin: "/api/v1/versements/manuel",
  },
];

/** Routes that do not need a session: login creates it, logout clears it (no API call with a token). */
const SANS_SESSION = ["auth/login", "auth/logout"];

describe("routes proxy", () => {
  it("chaque route de app/api figure dans la table des tests (ou est sans session)", () => {
    const racine = join(__dirname, "../app/api");
    const fichiers = (readdirSync(racine, { recursive: true }) as string[])
      .filter((f) => f.endsWith("route.ts"))
      .map((f) => relative(racine, join(racine, f)).replace(/\/route\.ts$/, ""))
      .sort();
    expect(fichiers).toEqual([...ROUTES.map((r) => r.fichier), ...SANS_SESSION].sort());
  });

  describe.each(ROUTES)("$fichier", ({ appeler, chemin }) => {
    it("sans jeton : 401, l’API n’est pas appelée", async () => {
      const res = await appeler(null);
      expect(res.status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("avec jeton : appelle l’API au bon chemin en Bearer", async () => {
      const res = await appeler("jeton");
      expect(res.status).toBe(200);
      expect(appel()).toEqual({ chemin, auth: "Bearer jeton" });
    });

    it("statut de l’API relayé (403)", async () => {
      fetchMock.mockImplementationOnce(async () => Response.json({ error: "interdit" }, { status: 403 }));
      const res = await appeler("jeton");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(403);
    });

    it("session terminée par l’API (401 SESSION_EXPIREE) : 401 et cookies effacés", async () => {
      fetchMock.mockImplementationOnce(async () => Response.json({ error: "expirée", code: "SESSION_EXPIREE" }, { status: 401 }));
      const res = await appeler("jeton");
      expect(res.status).toBe(401);
      expect(res.headers.get("set-cookie")).toMatch(/accessToken=;/);
    });
  });

  it("audit : tontine choisie transmise", async () => {
    await audit.GET(requete(`?tontineId=${ID}`));
    expect(appel().chemin).toBe(`/api/v1/dashboard/gestionnaire/audit?page=1&pageSize=20&tontineId=${ID}`);
  });

  it("paiements : id malformé écarté (tontine par défaut)", async () => {
    await paiements.GET(requete("?tontineId=pas-un-id&page=3"));
    expect(appel().chemin).toBe("/api/v1/dashboard/gestionnaire/versements?page=3&pageSize=20");
  });

  it("tontine : id valide transmis, id malformé écarté", async () => {
    await tontine.GET(requete(`?tontineId=${ID}`));
    expect(appel().chemin).toBe(`/api/v1/dashboard/gestionnaire/tontine?tontineId=${ID}`);
    fetchMock.mockClear();
    await tontine.GET(requete("?tontineId=x"));
    expect(appel().chemin).toBe("/api/v1/dashboard/gestionnaire/tontine");
  });

  it("corps de l’API relayé avec son statut", async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "interdit" }, { status: 403 }));
    const res = await tontine.GET(requete(""));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({ error: "interdit" });
  });

  it("API injoignable : 502", async () => {
    fetchMock.mockImplementationOnce(async () => { throw new TypeError("fetch failed"); });
    const res = await paiements.GET(requete(""));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(502);
  });
});

describe("espace membre", () => {
  const corps = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body ?? "null"));

  it("mes tontines, gouvernance et vote d'une tontine", async () => {
    await membreTontines.GET(requete(""), params({ path: ["mes-tontines"] }));
    expect(appel().chemin).toBe("/api/v1/tontines/mes-tontines");
    fetchMock.mockClear();
    await membreTontines.GET(requete(""), params({ path: [ID, "gouvernance"] }));
    expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/gouvernance`);
    fetchMock.mockClear();
    await membreTontines.POST(requete("", "jeton", { method: "POST", body: { pour: true } }), params({ path: [ID, "votes", ID2] }));
    expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/votes/${ID2}`);
    expect(corps()).toEqual({ pour: true });
  });

  it("versements d'une tontine : page et taille bornées, rien d'autre", async () => {
    await membreTontines.GET(requete("?page=2&pageSize=500&evil=1"), params({ path: [ID, "versements"] }));
    expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/versements?page=2&pageSize=100`);
  });

  it("versements d'une tontine : page entière entre 1 et 10000", async () => {
    const cas: [string, string][] = [
      ["?page=99999999", "page=10000"], ["?page=-3", "page=1"], ["?page=2.7", "page=2"], ["?page=abc", "page=1"],
      ["?page=1e400", "page=1"],
    ];
    for (const [q, attendu] of cas) {
      fetchMock.mockClear();
      await membreTontines.GET(requete(q), params({ path: [ID, "versements"] }));
      expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/versements?${attendu}&pageSize=20`);
    }
  });

  it("POST d'un membre : votes et rapport de séance seulement", async () => {
    await membreTontines.POST(requete("", "jeton", { method: "POST", body: { utilisateurId: ID2 } }), params({ path: [ID, "votes", "responsable"] }));
    expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/votes/responsable`);
    expect(corps()).toEqual({ utilisateurId: ID2 });
    fetchMock.mockClear();
    const seance = { date: "2026-11-14", titre: "AG", compteRendu: "ok", presents: [], decisions: [] };
    await membreTontines.POST(requete("", "jeton", { method: "POST", body: seance }), params({ path: [ID, "seances"] }));
    expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/seances`);
    expect(corps()).toEqual(seance);
  });

  it("POST d'une action du bureau par l'espace membre : 400 sans appel", async () => {
    const interdits = [
      [ID, "activate"], [ID, "close"], [ID, "relancer"], [ID, "rounds"], [ID, "votes"], [ID, "votes", "x-y-z"],
      [ID, "votes", ID2, "extra"], [ID, "seances", ID2], ["mes-tontines"], [ID], ["pas-un-id", "seances"],
    ];
    for (const path of interdits) {
      const res = await membreTontines.POST(requete("", "jeton", { method: "POST", body: {} }), params({ path }));
      expect(res.status, path.join("/")).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("historique (projet et tontine) : seuls les filtres connus passent, texte encodé et borné", async () => {
    const q = encodeURIComponent(" moteur & co ");
    await projets.GET(requete(`?categorie=paiements&participantId=${ID2}&q=${q}&evil=1`), params({ path: [ID, "chronologie"] }));
    expect(appel().chemin).toBe(`/api/v1/projets/${ID}/chronologie?categorie=paiements&participantId=${ID2}&q=moteur%20%26%20co`);
    fetchMock.mockClear();
    await membreTontines.GET(requete(`?categorie=../x&participantId=abc&q=${"a".repeat(300)}`), params({ path: [ID, "chronologie"] }));
    expect(appel().chemin).toBe(`/api/v1/tontines/${ID}/chronologie?q=${"a".repeat(100)}`);
  });

  it("segment invalide ou chemin vide : 400 sans appel", async () => {
    const cas = [
      membreTontines.GET(requete(""), params({ path: [] })),
      membreTontines.GET(requete(""), params({ path: [ID, "..%2F"] })),
      membreTontines.GET(requete(""), params({ path: ["a", "b", "c", "d", "e", "f"] })),
      projets.GET(requete(""), params({ path: [ID, "x/y"] })),
    ];
    for (const res of await Promise.all(cas)) expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mes versements : tontineId malformé écarté", async () => {
    await membreVersements.GET(requete("?tontineId=abc"));
    expect(appel().chemin).toBe("/api/v1/membres/moi/versements");
  });

  it("déclaration d'un membre (sans membreId) : moyen et référence transmis", async () => {
    await versementManuel.POST(requete("", "jeton", {
      method: "POST", body: { tontineId: ID, tourId: ID2, montant: 10000, moyen: " MTN MoMo ", reference: "TX-42", x: 1 },
    }));
    expect(corps()).toEqual({ tontineId: ID, tourId: ID2, montant: 10000, descriptionPreuve: "", moyen: "MTN MoMo", reference: "TX-42" });
  });

  it("déclaration du bureau pour un membre : membreId valide transmis dans le corps", async () => {
    await versementManuel.POST(requete("", "jeton", {
      method: "POST", body: { tontineId: ID, tourId: ID2, membreId: ID2, montant: 5000, descriptionPreuve: "Reçu 12" },
    }));
    expect(appel().chemin).toBe("/api/v1/versements/manuel");
    expect(corps()).toEqual({ tontineId: ID, tourId: ID2, membreId: ID2, montant: 5000, descriptionPreuve: "Reçu 12" });
  });

  it("déclaration : montant nul, négatif, infini ou au-delà de l'entier sûr refusé (400 sans appel)", async () => {
    for (const montant of [0, -5, Number.MAX_SAFE_INTEGER + 2, "5000"]) {
      const res = await versementManuel.POST(requete("", "jeton", { method: "POST", body: { tontineId: ID, tourId: ID2, montant } }));
      expect(res.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("invitation d'un projet : expirationJours=30 transmis, valeur invalide écartée", async () => {
    await projets.POST(requete("?expirationJours=30", "jeton", { method: "POST", body: {} }), params({ path: [ID, "invitation"] }));
    expect(appel().chemin).toBe(`/api/v1/projets/${ID}/invitation?expirationJours=30`);
    for (const q of ["?expirationJours=abc", "?expirationJours=999", "?expirationJours=-1", "?expirationJours=3%26x=1"]) {
      fetchMock.mockClear();
      await projets.POST(requete(q, "jeton", { method: "POST", body: {} }), params({ path: [ID, "invitation"] }));
      expect(appel().chemin).toBe(`/api/v1/projets/${ID}/invitation`);
    }
  });

  it("déclaration : membreId malformé refusé (400 sans appel)", async () => {
    const res = await versementManuel.POST(requete("", "jeton", { method: "POST", body: { tontineId: ID, tourId: ID2, membreId: "x", montant: 1 } }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("déclaration d'un paiement de projet par le membre : corps transmis tel quel", async () => {
    await projets.POST(requete("", "jeton", { method: "POST", body: { montant: 5000, moyen: "Espèces" } }), params({ path: [ID, "paiements"] }));
    expect(appel().chemin).toBe(`/api/v1/projets/${ID}/paiements`);
    expect(corps()).toEqual({ montant: 5000, moyen: "Espèces" });
  });
});

describe("comptes (admin)", () => {
  const corps = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body ?? "null"));

  it("liste : recherche encodée et bornée, page et taille validées", async () => {
    await adminUtilisateurs.GET(requete(`?recherche=${encodeURIComponent(" Awa & Co ")}&page=2&pageSize=500&evil=1`));
    expect(appel().chemin).toBe("/api/v1/admin/utilisateurs?page=2&pageSize=100&recherche=Awa%20%26%20Co");
  });

  it("création : seuls les champs attendus passent", async () => {
    await adminUtilisateurs.POST(requete("", "jeton", {
      method: "POST", body: { telephone: "+237670000001", nom: "Awa", motDePasse: "Provisoire1", role: "Membre", estActif: false },
    }));
    expect(appel()).toEqual({ chemin: "/api/v1/admin/utilisateurs", auth: "Bearer jeton" });
    expect(corps()).toEqual({ telephone: "+237670000001", nom: "Awa", role: "Membre", motDePasse: "Provisoire1" });
  });

  it("création sans mot de passe : aucun envoyé (l’API le génère)", async () => {
    await adminUtilisateurs.POST(requete("", "jeton", { method: "POST", body: { telephone: "+237670000001", nom: "Awa", role: "Membre" } }));
    expect(corps()).toEqual({ telephone: "+237670000001", nom: "Awa", role: "Membre" });
  });

  it("relancer : succès toujours { success: true }", async () => {
    fetchMock.mockImplementationOnce(async () => new Response(null, { status: 204 }));
    const res = await relancer.POST(requete("", "jeton", { method: "POST", body: { tontineId: ID, membreId: ID2 } }));
    expect(await res.json()).toEqual({ success: true });
  });

  it("création : corps invalide, 400 sans appel", async () => {
    const res = await adminUtilisateurs.POST(requete("", "jeton", { method: "POST", body: { telephone: 1 } }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("réinitialisation : mot de passe saisi transmis, sinon corps vide (généré par l’API)", async () => {
    await adminUtilisateurAction.POST(requete("", "jeton", { method: "POST", body: { motDePasse: "Remise2026x", role: "Admin" } }),
      params({ id: ID, action: "reinitialiser-mot-de-passe" }));
    expect(appel().chemin).toBe(`/api/v1/admin/utilisateurs/${ID}/reinitialiser-mot-de-passe`);
    expect(corps()).toEqual({ motDePasse: "Remise2026x" });
    fetchMock.mockClear();
    await adminUtilisateurAction.POST(requete("", "jeton", { method: "POST" }), params({ id: ID, action: "reinitialiser-mot-de-passe" }));
    expect(corps()).toEqual({});
  });

  it("rôle : seul nouveauRole passe", async () => {
    await adminUtilisateurAction.PUT(requete("", "jeton", { method: "PUT", body: { nouveauRole: "Gestionnaire", x: 1 } }),
      params({ id: ID, action: "role" }));
    expect(appel().chemin).toBe(`/api/v1/admin/utilisateurs/${ID}/role`);
    expect(corps()).toEqual({ nouveauRole: "Gestionnaire" });
  });

  it("id malformé, action inconnue, mauvaise méthode ou corps invalide : 400 sans appel", async () => {
    const cas: Promise<Response>[] = [
      adminUtilisateurAction.PUT(requete("", "jeton", { method: "PUT", body: { actif: true } }), params({ id: "abc", action: "actif" })),
      adminUtilisateurAction.POST(requete("", "jeton", { method: "POST" }), params({ id: ID, action: "supprimer" })),
      adminUtilisateurAction.POST(requete("", "jeton", { method: "POST", body: { actif: true } }), params({ id: ID, action: "actif" })),
      adminUtilisateurAction.PUT(requete("", "jeton", { method: "PUT" }), params({ id: ID, action: "reinitialiser-mot-de-passe" })),
      adminUtilisateurAction.PUT(requete("", "jeton", { method: "PUT", body: { actif: "non" } }), params({ id: ID, action: "actif" })),
      adminUtilisateurAction.PUT(requete("", "jeton", { method: "PUT", body: {} }), params({ id: ID, action: "role" })),
      adminUtilisateurAction.POST(requete("", "jeton", { method: "POST", body: { motDePasse: 12 } }), params({ id: ID, action: "reinitialiser-mot-de-passe" })),
    ];
    for (const res of await Promise.all(cas)) expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("session terminée par l’API", () => {
  it("401 SESSION_EXPIREE : cookies de session effacés", async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "expirée", code: "SESSION_EXPIREE" }, { status: 401 }));
    const res = await proxyToApi(requete(""), "/api/v1/x");
    expect(res.status).toBe(401);
    expect(res.cookies.get("accessToken")?.value).toBe("");
  });

  it("autre 401 : cookies conservés", async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "non" }, { status: 401 }));
    const res = await proxyToApi(requete(""), "/api/v1/x");
    expect(res.cookies.get("accessToken")).toBeUndefined();
  });
});
