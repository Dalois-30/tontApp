import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chargerProjets, filtrerProjets, VueProjetsAdmin, type EtatProjets } from "./ProjetsAdmin";
import type { ProjetAdminItem } from "@/lib/types";

const projet = (nom: string, id: string): ProjetAdminItem => ({
  id, nom, statut: "Ouvert", participantsCount: 20, objectif: 25_740_000, totalCollecte: 13_156_000,
  progression: 51.1, dateDebut: "2025-01-05T00:00:00", createdAt: "2026-12-01T10:00:00Z",
});
const PJLSV = projet("Projet Jeunesse Lumière Santé et Vie", "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b");
const AUTRE = projet("Salle des fêtes", "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");

const rien = () => {};
const vue = (etat: EtatProjets, q = "") => renderToStaticMarkup(<VueProjetsAdmin etat={etat} q={q} onQ={rien} page={1} onPage={rien} />);

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn<Fetch>>;
beforeEach(() => {
  fetchMock = vi.fn<Fetch>(async () => Response.json({ items: [PJLSV, AUTRE], totalCount: 2, page: 1, pageSize: 20, totalPages: 1 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("page admin des projets", () => {
  it("charge la première page et affiche les projets et le total", async () => {
    const etat = await chargerProjets(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/projets?page=1&pageSize=20");
    const html = vue(etat);
    expect(html).toContain("2 projet(s) sur la plateforme.");
    expect(html).toContain("Projet Jeunesse Lumière Santé et Vie");
    expect(html).toContain("Salle des fêtes");
    expect(html).toContain("51,1 %");
  });

  it("recherche sans tenir compte des accents ni de la casse", async () => {
    const etat = await chargerProjets(1);
    expect(filtrerProjets([PJLSV, AUTRE], "LUMIERE sante").map((p) => p.nom)).toEqual([PJLSV.nom]);
    const html = vue(etat, "fetes");
    expect(html).toContain("Salle des fêtes");
    expect(html).not.toContain("Projet Jeunesse");
  });

  it("pendant le chargement : sous-titre neutre, pas de « 0 projet(s) »", () => {
    const html = vue({ statut: "chargement" });
    expect(html).toContain("Chargement…");
    expect(html).not.toContain("0 projet(s)");
  });

  it("réponse en erreur : avis d'erreur, pas l'état vide", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    const html = vue(await chargerProjets(1));
    expect(html).toContain("notice-err");
    expect(html).toContain("Impossible de charger les projets.");
    expect(html).not.toContain("Aucun projet trouvé");
  });

  it("réseau coupé : avis d'erreur, le chargement se termine", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await chargerProjets(1)).toEqual({ statut: "erreur" });
  });
});
