import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TableauProjets } from "./TableauProjets";
import type { ProjetAdminItem } from "@/lib/types";

const projet: ProjetAdminItem = {
  id: "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b",
  nom: "Projet Jeunesse Lumière Santé et Vie",
  statut: "Ouvert",
  participantsCount: 20,
  objectif: 25_740_000,
  totalCollecte: 13_156_000,
  progression: 51.1,
  dateDebut: "2025-01-05T00:00:00",
  createdAt: "2026-12-01T10:00:00Z",
};

describe("liste admin des projets", () => {
  it("une ligne : nom lié au détail, statut, participants, montants, progression à la française, dates", () => {
    const html = renderToStaticMarkup(<TableauProjets projets={[projet]} loading={false} />);
    expect(html).toContain(`href="/gestionnaire/projets/${projet.id}"`);
    expect(html).toContain("Projet Jeunesse Lumière Santé et Vie");
    expect(html).toContain("Ouvert");
    expect(html).toContain(">20<");
    expect(html).toMatch(/25.740.000 FCFA/);
    expect(html).toMatch(/13.156.000 FCFA/);
    expect(html).toContain("51,1 %");
    expect(html).toMatch(/5 janv\. 2025/);
    expect(html).toMatch(/1 déc\. 2026/);
    for (const col of ["Nom", "Statut", "Participants", "Objectif", "Collecté", "Progression", "Début", "Créé le"])
      expect(html).toContain(`>${col}</th>`);
  });

  it("aucun projet : état vide", () => {
    expect(renderToStaticMarkup(<TableauProjets projets={[]} loading={false} />)).toContain("Aucun projet trouvé");
  });

  it("chargement", () => {
    expect(renderToStaticMarkup(<TableauProjets projets={[]} loading />)).toContain("Chargement…");
  });
});
