import { describe, expect, it } from "vitest";
import {
  blocageDeclarationProjet, blocageDeclarationTontine, blocagePalierProjet, dateSure, filtrerParticipants,
  formatMontantDevise, grouperParMois, jourSur, libelleDevise, libelleModeVote, lireMontant, messageErreur, monMembre,
  montantSuggere, paliersProposes, porteeChangementPalier, reglesPalier, statutVersementMoi, toursDus, trierParRang,
  voteResponsableOuvert,
} from "./membre";
import { formatMontant, formatNombre } from "./format";
import type { MembreDto, ReglesProjet, TontineDto } from "./types";

const REGLES: ReglesProjet = {
  paiementPartielAutorise: true, tropPercu: "Reporter", hausseRetroactive: false, hausseSoumiseAValidation: false,
  baisseAutorisee: false, baisseSoumiseAValidation: true, baisseRetroactive: false, rattrapageAdhesionTardive: false,
};
const n = (s: string) => s.replace(/[  ]/g, " ");

describe("projet : déclaration et palier", () => {
  it("montant proposé : le reste dû, sinon une échéance au palier", () => {
    expect(montantSuggere({ resteDuExigible: 7000, palierActuel: 5000 })).toBe("7000");
    expect(montantSuggere({ resteDuExigible: 0, palierActuel: 5000 })).toBe("5000");
    expect(montantSuggere(undefined)).toBe("");
  });
  it("paliers proposés : la baisse seulement si les règles l'autorisent", () => {
    expect(paliersProposes([2000, 5000, 10000], 5000, { baisseAutorisee: false })).toEqual([5000, 10000]);
    expect(paliersProposes([2000, 5000, 10000], 5000, { baisseAutorisee: true })).toEqual([2000, 5000, 10000]);
  });
  it("portée d'un changement : rétroactivité et validation lues dans les règles", () => {
    const hausse = n(porteeChangementPalier(REGLES, 5000, 10000, "Awa"));
    expect(hausse).toContain("Passer de 5 000 FCFA à 10 000 FCFA");
    expect(hausse).toContain("à partir de la prochaine échéance");
    expect(hausse).not.toContain("doit valider");
    const baisse = n(porteeChangementPalier({ ...REGLES, baisseAutorisee: true, baisseRetroactive: true }, 5000, 2000, "Awa"));
    expect(baisse).toContain("réparti au nouveau palier");
    expect(baisse).toContain("Le trésorier (Awa) doit valider");
  });
  it("règles de palier en une phrase", () => {
    expect(reglesPalier(REGLES)).toBe("Hausse : immédiate, à partir de la prochaine échéance. Baisse non autorisée dans ce projet.");
  });
  it("membres : recherche sans accents, filtre, ceux qui doivent le plus d'abord", () => {
    const liste = [
      { nom: "Zoé", resteDuExigible: 0 }, { nom: "Éric", resteDuExigible: 3000 }, { nom: "Awa", resteDuExigible: 3000 }, { nom: "Paul", resteDuExigible: 9000 },
    ];
    expect(filtrerParticipants(liste, "", "tous").map((x) => x.nom)).toEqual(["Paul", "Awa", "Éric", "Zoé"]);
    expect(filtrerParticipants(liste, "eric", "tous").map((x) => x.nom)).toEqual(["Éric"]);
    expect(filtrerParticipants(liste, "", "ajour").map((x) => x.nom)).toEqual(["Zoé"]);
    expect(filtrerParticipants(liste, "", "retard")).toHaveLength(3);
  });
});

const membre = (m: Partial<MembreDto>): MembreDto => ({ id: "m1", nom: "Awa", statut: "a_payer", utilisateurId: "u1", ...m });
const tontine = (membres: MembreDto[]): TontineDto => ({
  id: "t", nom: "T", description: "", montantCotisation: 10000, periodicite: "Monthly", maxMembres: 10, status: "Active",
  membres, createdAt: "2026-01-01T00:00:00Z",
  tours: [
    { id: "r1", numero: 1, status: "Cloture", dateOuverture: "2026-01-01T00:00:00Z" },
    { id: "r2", numero: 2, status: "Cloture", dateOuverture: "2026-02-01T00:00:00Z" },
    { id: "r3", numero: 3, status: "Ouvert", dateOuverture: "2026-03-01T00:00:00Z" },
  ],
});

describe("tontine : tours dus (lus dans les restes du serveur)", () => {
  it("le tour ouvert puis les tours en retard, avec leur reste", () => {
    const m = membre({ resteTour: 4000, toursImpayes: [1, 2], restesImpayes: [10000, 2500] });
    expect(toursDus(tontine([m]), m).map((x) => [x.numero, x.reste, x.enCours])).toEqual([[3, 4000, true], [1, 10000, false], [2, 2500, false]]);
  });
  it("bénéficiaire ou non dû : seul l'arriéré est proposé", () => {
    const m = membre({ statut: "beneficiaire", resteTour: 0, toursImpayes: [2], restesImpayes: [10000] });
    expect(toursDus(tontine([m]), m).map((x) => x.numero)).toEqual([2]);
  });
  it("suspendu, adhésion en attente ou tout couvert : rien", () => {
    for (const statut of ["suspendu", "adhesion_en_attente"]) expect(toursDus(tontine([]), membre({ statut, resteTour: 10000 }))).toEqual([]);
    expect(toursDus(tontine([]), membre({ statut: "en_attente", resteTour: 0, toursImpayes: [] }))).toEqual([]);
  });
  it("restes non alignés : la cotisation entière (ancienne API)", () => {
    const m = membre({ resteTour: 0, toursImpayes: [1], restesImpayes: [] });
    expect(toursDus(tontine([m]), m).map((x) => x.reste)).toEqual([10000]);
  });
  it("mon membre : par le compte lié", () => {
    const t = tontine([membre({ id: "a", utilisateurId: "u9" }), membre({ id: "b", utilisateurId: "u1" })]);
    expect(monMembre(t, "u1")?.id).toBe("b");
    expect(monMembre(t, "")).toBeUndefined();
  });
  it("statut de mes versements", () => {
    expect(statutVersementMoi("EnAttente")).toBe("en_attente");
    expect(statutVersementMoi("Confirme")).toBe("confirme");
    expect(statutVersementMoi("Echoue")).toBe("rejete");
  });
});

describe("erreurs de l'API en français", () => {
  it("messages connus traduits", () => {
    expect(messageErreur("You can only declare your own payments.", "x")).toBe("Vous ne pouvez déclarer que vos propres paiements.");
    expect(messageErreur("Payments are only possible on an open project.", "x")).toContain("pas ouvert");
  });
  it("refus de paiement partiel ou de trop-perçu : montant repris", () => {
    expect(messageErreur("Partial payments are not allowed: at least 5,000 XAF is expected (instalment 3).", "x"))
      .toBe(`Les paiements partiels ne sont pas autorisés : au moins ${formatMontant(5000)} sont attendus (échéance 3).`);
    expect(messageErreur("Overpayment is not allowed: at most 12,000 XAF can be received now.", "x")).toContain(`au plus ${formatMontant(12000)}`);
    expect(messageErreur("Overpayment is not allowed: at most 12 000 XAF can be received now.", "x")).toContain(`au plus ${formatMontant(12000)}`);
    expect(messageErreur("Overpayment is not allowed: at most 1,500 EUR can be received now.", "x")).toContain(`au plus ${formatNombre(1500)} EUR`);
  });
  it("message déjà en français conservé, anglais inconnu ou vide : repli français", () => {
    const fr = "La cotisation de Awa sur ce tour est déjà entièrement payée et validée : rien de plus n'est dû.";
    expect(messageErreur(fr, "x")).toBe(fr);
    expect(messageErreur("Something unexpected happened.", "Déclaration impossible.")).toBe("Déclaration impossible.");
    expect(messageErreur(undefined, "Déclaration impossible.")).toBe("Déclaration impossible.");
  });
});

describe("historique", () => {
  it("groupé par mois, dans l'ordre reçu", () => {
    const e = (h: string, s: number) => ({ horodatage: h, categorie: "paiements" as const, action: "a", resume: "r", acteurNom: "", participantId: null, source: "projet", sequence: s });
    const g = grouperParMois([e("2026-11-20T10:00:00Z", 3), e("2026-11-02T10:00:00Z", 2), e("2026-10-15T10:00:00Z", 1)]);
    expect(g.map((x) => [x.mois, x.items.length])).toEqual([["Novembre 2026", 2], ["Octobre 2026", 1]]);
  });
  it("date illisible : « Date inconnue », sans planter", () => {
    const e = { horodatage: "pas une date", categorie: "paiements" as const, action: "a", resume: "r", acteurNom: "", participantId: null, source: "projet", sequence: 1 };
    expect(grouperParMois([e]).map((x) => x.mois)).toEqual(["Date inconnue"]);
    expect(dateSure("pas une date")).toBe("Date inconnue");
    expect(jourSur(undefined)).toBe("Date inconnue");
    expect(jourSur("2026-11-15T10:00:00Z")).toContain("2026");
  });
});

describe("montants et devise", () => {
  it("XAF et XOF s'affichent en FCFA, une autre devise telle quelle", () => {
    expect(libelleDevise("XAF")).toBe("FCFA");
    expect(libelleDevise("xof")).toBe("FCFA");
    expect(libelleDevise(undefined)).toBe("FCFA");
    expect(libelleDevise("EUR")).toBe("EUR");
    expect(formatMontantDevise(5000, "XAF")).toBe(formatMontant(5000));
    expect(formatMontantDevise(5000, "EUR")).toBe(`${formatNombre(5000)} EUR`);
  });
  it("montant saisi : entier positif exact seulement", () => {
    expect(lireMontant("10 000")).toBe(10000);
    expect(lireMontant("")).toBeNull();
    expect(lireMontant("0")).toBeNull();
    expect(lireMontant("12a")).toBeNull();
    expect(lireMontant("99999999999999999999")).toBeNull();
    expect(lireMontant(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("qui peut déclarer", () => {
  it("projet : ouvert et participant actif seulement, avec la raison sinon", () => {
    expect(blocageDeclarationProjet("Ouvert", "Actif")).toBeNull();
    expect(blocageDeclarationProjet("Ouvert", undefined)).toBeNull();
    expect(blocageDeclarationProjet("Brouillon", "Actif")).toContain("pas encore ouvert");
    expect(blocageDeclarationProjet("Clos", "Actif")).toContain("clos");
    expect(blocageDeclarationProjet("Ouvert", "Suspendu")).toContain("suspendue");
    expect(blocageDeclarationProjet("Ouvert", "Demissionnaire")).toContain("quitté");
    expect(blocageDeclarationProjet("Ouvert", "Exclu")).toContain("exclu");
    expect(blocagePalierProjet("Brouillon", "Actif")).toBeNull();
    expect(blocagePalierProjet("Clos", "Actif")).toContain("terminé");
    expect(blocagePalierProjet("Ouvert", "Exclu")).toContain("exclu");
  });
  it("tontine : démarrée, non suspendue, adhésion active", () => {
    expect(blocageDeclarationTontine("Active", "a_payer")).toBeNull();
    expect(blocageDeclarationTontine("Completed", "en_retard")).toBeNull();
    expect(blocageDeclarationTontine("Draft", "a_payer")).toContain("pas encore démarré");
    expect(blocageDeclarationTontine("Suspended", "a_payer")).toContain("suspendue");
    expect(blocageDeclarationTontine("Cancelled", "a_payer")).toContain("annulée");
    expect(blocageDeclarationTontine("Active", "suspendu")).toContain("suspendue");
    expect(blocageDeclarationTontine("Active", "adhesion_en_attente")).toContain("attend l'accord");
  });
});

describe("membres et votes", () => {
  it("les membres sans rang passent en dernier", () => {
    const m = (nom: string, rang?: number) => ({ nom, rang });
    expect(trierParRang([m("Zoé"), m("Awa", 2), m("Bob", 1), m("Ali")]).map((x) => x.nom)).toEqual(["Bob", "Awa", "Ali", "Zoé"]);
  });
  it("mode de vote inconnu : libellé de repli ; vote sur le responsable ouvert détecté", () => {
    expect(libelleModeVote("MajoriteDesMembres")).toBe("majorité de tous les membres");
    expect(libelleModeVote("Inconnu")).toContain("règles du groupe");
    expect(voteResponsableOuvert([{ statut: "Ouvert", objet: "ChangementResponsable" }])).toBe(true);
    expect(voteResponsableOuvert([{ statut: "Adopte", objet: "ChangementResponsable" }])).toBe(false);
  });
});
