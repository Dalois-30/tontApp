import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AvisErreur, BandeEcheances, DeclarationPaiement, DeviseProvider, LegendeEcheances, Ligne, Onglets, Puces, VoirPlus } from "./commun";
import { BureauEtVotes, dateSeanceValide, FormulaireSeance, Seances } from "./Gouvernance";
import type { Gouvernance, Vote } from "@/lib/types";

const rien = () => {};

describe("composants communs", () => {
  it("onglets : l'actif est sélectionné, le compteur affiché seulement s'il est positif", () => {
    const html = renderToStaticMarkup(<Onglets label="Sections" actif="b" onChoix={rien}
      onglets={[{ cle: "a", label: "Ma situation", compteur: 0 }, { cle: "b", label: "Membres", compteur: 3 }]} />);
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/aria-selected="true"[^>]*data-testid="onglet-b"/);
    expect(html).toMatch(/aria-selected="false"[^>]*data-testid="onglet-a"/);
    expect(html).toContain(">3</span>");
    expect(html).toContain("flex-wrap"); // never a horizontal scroll on a phone
  });

  it("puces : choix unique accessible", () => {
    const html = renderToStaticMarkup(<Puces label="Moyen" valeur="MTN MoMo" onChoix={rien}
      options={[{ valeur: "Espèces", label: "Espèces" }, { valeur: "MTN MoMo", label: "MTN MoMo" }]} />);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true"[^>]*>MTN MoMo/);
  });

  it("bande d'échéances : seules les échues, résumé lisible", () => {
    const e = (numero: number, statut: "soldee" | "partielle" | "en_retard" | "a_venir") =>
      ({ numero, date: "2026-0" + numero + "-01T00:00:00Z", palier: 5000, paye: statut === "soldee" ? 5000 : 0, reste: 0, statut });
    const html = renderToStaticMarkup(<BandeEcheances echeances={[e(1, "soldee"), e(2, "en_retard"), e(3, "a_venir")]} />);
    expect(html).toContain('aria-label="1 échéances soldées sur 2"');
    expect(html.match(/<span /g)).toHaveLength(2);
  });

  it("légende : « à venir » seulement quand la bande montre les échéances à venir", () => {
    expect(renderToStaticMarkup(<LegendeEcheances />)).not.toContain("à venir");
    expect(renderToStaticMarkup(<LegendeEcheances avenir />)).toContain("à venir");
  });

  it("bande d'échéances : montants dans la devise du groupe", () => {
    const e = { numero: 1, date: "2026-01-01T00:00:00Z", palier: 5000, paye: 5000, reste: 0, statut: "soldee" as const };
    expect(renderToStaticMarkup(<DeviseProvider devise="EUR"><BandeEcheances echeances={[e]} /></DeviseProvider>)).toMatch(/5.000 EUR/);
    expect(renderToStaticMarkup(<DeviseProvider devise="XAF"><BandeEcheances echeances={[e]} /></DeviseProvider>)).toMatch(/5.000 FCFA/);
  });

  const declaration = (props: Partial<Parameters<typeof DeclarationPaiement>[0]>) => renderToStaticMarkup(
    <DeclarationPaiement titre="Déclarer" sousTitre="Remettez l'argent" blocage={null} montant="5000" onMontant={rien}
      moyen="Espèces" onMoyen={rien} reference="" onReference={rien} busy={false} onSubmit={rien} bouton="Déclarer le paiement" {...props} />);

  it("déclaration : le formulaire quand c'est permis, l'avis seul sinon", () => {
    expect(declaration({})).toContain('data-testid="form-declaration"');
    const bloque = declaration({ blocage: "Le projet est clos : aucun paiement ne peut plus être déclaré." });
    expect(bloque).toContain("Le projet est clos");
    expect(bloque).not.toContain("<form");
    const rienDu = declaration({ rien: <p>Aucune cotisation due</p> });
    expect(rienDu).toContain("Aucune cotisation due");
    expect(rienDu).not.toContain("<form");
    expect(declaration({ devise: "EUR" })).toContain("Montant versé (EUR)");
  });

  it("erreur de section et « Voir plus »", () => {
    expect(renderToStaticMarkup(<AvisErreur erreur={null} />)).toBe("");
    expect(renderToStaticMarkup(<AvisErreur erreur="Vos versements n'ont pas pu être chargés." />)).toContain('role="alert"');
    expect(renderToStaticMarkup(<VoirPlus onClick={rien} reste={3} />)).toContain("Voir plus (3 restants)");
  });

  it("ligne : libellé et valeur", () => {
    const html = renderToStaticMarkup(<dl><Ligne label="Reste dû" ton="bad">7 000 FCFA</Ligne></dl>);
    expect(html).toContain("<dt");
    expect(html).toContain("text-bad");
  });
});

const vote = (v: Partial<Vote>): Vote => ({
  id: "v1", objet: "ChangementResponsable", candidatId: "u2", candidatNom: "Bello", proposeParNom: "Awa",
  ouvertLe: "2026-12-01T10:00:00Z", fermeLe: "2026-12-08T10:00:00Z", statut: "Ouvert", pour: 2, contre: 1, electeurs: 6,
  monVote: null, peutVoter: true, mode: "MajoriteDesVotants", quorumPourcent: 50, closLe: null, ...v,
});
const gouvernance = (votes: Vote[]): Gouvernance => ({
  type: "projets", groupeId: "g", groupeNom: "Moulin", bureau: { responsableId: "u1", responsableNom: "Awa", tresorierId: "u3", tresorierNom: "Chantal" },
  regles: { modeVote: "MajoriteDesVotants", quorumPourcent: 50, dureeVoteJours: 7 }, mesRoles: [],
  membres: [{ utilisateurId: "u1", nom: "Awa", actif: true, roles: ["responsable"] }, { utilisateurId: "u2", nom: "Bello", actif: true, roles: [] }],
  votes, journalValide: true,
  seances: [{ id: "s1", date: "2026-11-30T00:00:00Z", titre: "Assemblée de novembre", lieu: "Chez Awa", presents: ["Awa", "Bello"],
    ordreDuJour: null, compteRendu: "Achat du moteur.", decisions: ["Acompte de 50 000 FCFA"], auteurNom: "Awa", redigeeLe: "2026-11-30T00:00:00Z" }],
});

describe("gouvernance vue par un membre", () => {
  it("bureau et vote en cours : le membre vote, aucune action du bureau, pas de seconde proposition", () => {
    const html = renderToStaticMarkup(<BureauEtVotes base="/api/projets/x" g={gouvernance([vote({})])} setG={rien} />);
    expect(html).toContain("Chantal");
    expect(html).toContain("Bello comme responsable");
    expect(html).toContain(">Pour</button>");
    expect(html).toContain(">Contre</button>");
    expect(html).not.toContain("Proposer un nouveau responsable");
    expect(html).toContain("déjà en cours");
    expect(html).not.toMatch(/Nommer/);
  });

  it("sans vote en cours : le membre peut proposer un nouveau responsable", () => {
    const html = renderToStaticMarkup(<BureauEtVotes base="/api/projets/x" g={gouvernance([])} setG={rien} />);
    expect(html).toContain("Proposer un nouveau responsable");
  });

  it("bureau : liste de définitions valide (seulement dt et dd dans chaque groupe)", () => {
    const html = renderToStaticMarkup(<BureauEtVotes base="/api/projets/x" g={gouvernance([])} setG={rien} />);
    const dl = /<dl[^>]*data-testid="bureau"[^>]*>(.*?)<\/dl>/.exec(html)![1];
    const groupes = dl.match(/<div[^>]*>(.*?)<\/div>/g)!;
    expect(groupes).toHaveLength(2);
    for (const g of groupes) {
      const interieur = g.replace(/^<div[^>]*>|<\/div>$/g, "");
      expect(interieur.replace(/<(dt|dd)[^>]*>.*?<\/\1>/g, "")).toBe("");
    }
  });

  it("mode de vote inconnu : libellé de repli, jamais « undefined »", () => {
    const g = gouvernance([vote({ mode: "Nouveau" as Vote["mode"] })]);
    const html = renderToStaticMarkup(<BureauEtVotes base="/api/projets/x" g={{ ...g, regles: { ...g.regles, modeVote: "Nouveau" as Vote["mode"] } }} setG={rien} />);
    expect(html).not.toContain("undefined");
    expect(html).toContain("règles du groupe");
  });

  it("vote où le membre ne vote pas : explication, sans boutons ; vote terminé avec son résultat", () => {
    const html = renderToStaticMarkup(<BureauEtVotes base="/api/projets/x"
      g={gouvernance([vote({ peutVoter: false }), vote({ id: "v2", statut: "Adopte", closLe: "2026-11-01T00:00:00Z" })])} setG={rien} />);
    expect(html).toContain("Seuls les membres actifs");
    expect(html).not.toContain(">Pour</button>");
    expect(html).toContain("Adopté");
  });

  it("séances : décisions visibles, compte rendu replié", () => {
    const html = renderToStaticMarkup(<Seances base="/api/projets/x" g={gouvernance([])} setG={rien} />);
    expect(html).toContain("Rédiger un rapport");
    expect(html).toContain("Assemblée de novembre");
    expect(html).toContain("Acompte de 50 000 FCFA");
    expect(html).not.toContain("Achat du moteur.");
    expect(html).toContain("Lire le compte rendu");
  });

  it("rapport de séance : mêmes champs que l'application mobile", () => {
    const html = renderToStaticMarkup(<FormulaireSeance base="/api/membre/tontines/x" g={gouvernance([])} setG={rien} onFini={rien} />);
    for (const champ of ["Date de la séance", "Titre", "Lieu", "Présents (0)", "Ordre du jour", "Compte rendu", "Décisions prises",
      "+ Ajouter une décision", "Publier le rapport", "ne peut plus être modifié"]) expect(html).toContain(champ);
    expect(html).toContain('type="date"');
    expect(html).toContain(">Awa</button>");
    expect(html).toContain(">Bello</button>");
  });

  it("date de séance : une vraie date du calendrier", () => {
    expect(dateSeanceValide("2026-11-14")).toBe("2026-11-14");
    expect(dateSeanceValide("2026-02-30")).toBeNull();
    expect(dateSeanceValide("14/11/2026")).toBeNull();
    expect(dateSeanceValide("")).toBeNull();
  });
});
