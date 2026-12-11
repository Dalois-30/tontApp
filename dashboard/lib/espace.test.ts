import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  choisirEspace, determinerEspace, encoderCookieEspace, espaceApresConnexion, lireCookieEspace, navigationDuProfil,
  projetAvecSiege, siegesDuBureau,
} from "./espace";
import { espaceDuChemin, lienActif, liensDeLEspace } from "@/components/Sidebar";

describe("choisirEspace", () => {
  it("l'administrateur arrive sur /admin, même membre d'un bureau", () => {
    expect(choisirEspace("Admin", { tontinesBureau: 2, projetsGeres: 1 })).toBe("/admin");
    expect(choisirEspace("Admin", null)).toBe("/admin");
  });
  it("un siège au bureau d'une tontine ou d'un projet ouvre l'espace du bureau", () => {
    expect(choisirEspace("Membre", { tontinesBureau: 1, projetsGeres: 0 })).toBe("/gestionnaire");
    expect(choisirEspace("Gestionnaire", { tontinesBureau: 0, projetsGeres: 1 })).toBe("/gestionnaire");
  });
  it("sans siège, ou sièges inconnus : espace membre", () => {
    expect(choisirEspace("Membre", { tontinesBureau: 0, projetsGeres: 0 })).toBe("/membre");
    expect(choisirEspace("Gestionnaire", { tontinesBureau: 0, projetsGeres: 0 })).toBe("/membre");
    expect(choisirEspace("Membre", null)).toBe("/membre");
    expect(choisirEspace(undefined, null)).toBe("/membre");
  });
});

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn<Fetch>>;
beforeEach(() => { fetchMock = vi.fn<Fetch>(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

const repondre = (tontines: unknown, projets: unknown) => fetchMock.mockImplementation(async (url) =>
  new URL(url).pathname.endsWith("/gestionnaire/tontines") ? Response.json(tontines) : Response.json(projets));

describe("siegesDuBureau", () => {
  it("compte les tontines du bureau et les projets gérés, avec le jeton en Bearer", async () => {
    repondre([{ id: "a" }, { id: "b" }], [{ role: "gestionnaire" }, { role: "participant" }]);
    expect(await siegesDuBureau("jeton")).toEqual({ tontinesBureau: 2, projetsGeres: 1 });
    const chemins = fetchMock.mock.calls.map(([u]) => new URL(u).pathname).sort();
    expect(chemins).toEqual(["/api/v1/dashboard/gestionnaire/tontines", "/api/v1/projets"]);
    for (const [, init] of fetchMock.mock.calls) expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer jeton");
  });
  it("API en erreur ou injoignable : null", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "x" }, { status: 403 }));
    expect(await siegesDuBureau("j")).toBeNull();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await siegesDuBureau("j")).toBeNull();
  });
  it("espaceApresConnexion", async () => {
    repondre([], [{ role: "participant" }]);
    expect(await espaceApresConnexion("j", "Membre")).toBe("/membre");
    repondre([{ id: "t" }], []);
    expect(await espaceApresConnexion("j", "Membre")).toBe("/gestionnaire");
  });
  it("trésorier ou responsable d'un projet : siège au bureau (rôle ou liste de rôles de l'API)", async () => {
    expect(projetAvecSiege({ role: "gestionnaire" })).toBe(true);
    expect(projetAvecSiege({ role: "participant", roles: ["tresorier", "participant"] })).toBe(true);
    expect(projetAvecSiege({ mesRoles: ["responsable"] })).toBe(true);
    expect(projetAvecSiege({ role: "participant", roles: ["participant", "admin"] })).toBe(false);
    expect(projetAvecSiege(null)).toBe(false);
    repondre([], [{ role: "participant", roles: ["tresorier"] }]);
    expect(await espaceApresConnexion("j", "Membre")).toBe("/gestionnaire");
  });
  it("un appel en échec ne cache pas le siège trouvé par l'autre", async () => {
    fetchMock.mockImplementation(async (url) => new URL(url).pathname.endsWith("/gestionnaire/tontines")
      ? Response.json({ error: "x" }, { status: 500 }) : Response.json([{ role: "gestionnaire" }]));
    expect(await siegesDuBureau("j")).toEqual({ tontinesBureau: 0, projetsGeres: 1 });
    fetchMock.mockImplementation(async (url) => {
      if (new URL(url).pathname.endsWith("/projets")) throw new TypeError("fetch failed");
      return Response.json([{ id: "t" }]);
    });
    expect(await siegesDuBureau("j")).toEqual({ tontinesBureau: 1, projetsGeres: 0 });
  });
  it("un appel en échec et aucun siège chez l'autre : inconnu (pas une certitude)", async () => {
    fetchMock.mockImplementation(async (url) => new URL(url).pathname.endsWith("/projets")
      ? Response.json({ error: "x" }, { status: 503 }) : Response.json([]));
    expect(await siegesDuBureau("j")).toBeNull();
    expect(await determinerEspace("j", "Membre")).toEqual({ espace: "/membre", sur: false });
  });
  it("sans jeton : aucun appel", async () => {
    expect(await siegesDuBureau("")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("chaque appel est borné dans le temps", async () => {
    repondre([], []);
    await siegesDuBureau("j");
    for (const [, init] of fetchMock.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("cookie de l'espace", () => {
  it("lié au compte : un autre compte ou une valeur altérée ne compte pas", () => {
    const v = encoderCookieEspace("u1", "/gestionnaire");
    expect(lireCookieEspace(v, "u1")).toBe("/gestionnaire");
    expect(lireCookieEspace(v, "u2")).toBeNull();
    expect(lireCookieEspace("u1|/ailleurs", "u1")).toBeNull();
    expect(lireCookieEspace(undefined, "u1")).toBeNull();
    expect(lireCookieEspace(v, "")).toBeNull();
  });
});

describe("navigation du profil", () => {
  it("l'espace du compte et son siège au bureau", () => {
    expect(navigationDuProfil("Admin", "/admin")).toEqual({ espace: "admin", siegeBureau: false });
    expect(navigationDuProfil("Membre", "/gestionnaire")).toEqual({ espace: "bureau", siegeBureau: true });
    expect(navigationDuProfil("Gestionnaire", "/membre")).toEqual({ espace: "membre", siegeBureau: false });
    expect(navigationDuProfil("Membre", null)).toEqual({ espace: "membre", siegeBureau: false });
  });
});

describe("navigation (Sidebar)", () => {
  it("lien actif : sa page et ses sous-pages, pas un chemin qui commence pareil", () => {
    const membre = { label: "Mes groupes", href: "/membre", icon: "users" };
    expect(lienActif(membre, "/membre")).toBe(true);
    expect(lienActif(membre, "/membre/projets/x")).toBe(true);
    expect(lienActif(membre, "/membres-du-bureau")).toBe(false);
    const bureau = { label: "Tontine", href: "/gestionnaire", icon: "home", exact: true };
    expect(lienActif(bureau, "/gestionnaire")).toBe(true);
    expect(lienActif(bureau, "/gestionnaire/paiements")).toBe(false);
  });
  it("l'espace suit le chemin, sinon celui donné par la page", () => {
    expect(espaceDuChemin("/membre", "Membre")).toBe("membre");
    expect(espaceDuChemin("/membre/projets/x", "Admin")).toBe("membre");
    expect(espaceDuChemin("/gestionnaire/paiements", "Admin")).toBe("bureau");
    expect(espaceDuChemin("/admin/comptes", "Admin")).toBe("admin");
    expect(espaceDuChemin("/profil", "Membre", "membre")).toBe("membre");
    expect(espaceDuChemin("/profil", "Admin")).toBe("admin");
    expect(espaceDuChemin("/membres-du-bureau", "Membre")).toBe("bureau");
  });
  const hrefs = (e: Parameters<typeof liensDeLEspace>[0], role: string, bureau: boolean) => liensDeLEspace(e, role, bureau).map((i) => i.href);
  it("membre simple : ses groupes, sans lien vers le bureau ni l'administration", () => {
    expect(hrefs("membre", "Membre", false)).toEqual(["/membre"]);
  });
  it("membre du bureau : lien vers l'espace du bureau ; le bureau renvoie vers « Mon espace membre »", () => {
    expect(hrefs("membre", "Membre", true)).toEqual(["/membre", "/gestionnaire"]);
    const bureau = liensDeLEspace("bureau", "Membre", true);
    expect(bureau.find((i) => i.href === "/membre")?.label).toBe("Mon espace membre");
    expect(bureau.some((i) => i.href === "/admin")).toBe(false);
  });
  it("administrateur : « Mon espace membre » depuis l'administration, et retour", () => {
    expect(liensDeLEspace("admin", "Admin", false).find((i) => i.href === "/membre")?.label).toBe("Mon espace membre");
    expect(hrefs("membre", "Admin", false)).toEqual(["/membre", "/admin"]);
  });
  it("administrateur : onglet « Projets » juste après les tontines", () => {
    const admin = liensDeLEspace("admin", "Admin", false);
    expect(admin.find((i) => i.href === "/admin/projets")?.label).toBe("Projets");
    expect(admin.map((i) => i.href).slice(1, 3)).toEqual(["/admin/tontines", "/admin/projets"]);
  });
});
