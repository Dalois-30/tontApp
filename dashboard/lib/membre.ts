/**
 * Pure helpers of the member's space (/membre), ported from the mobile member screens. They only read what
 * the API computed (remainders, statuses, rules): no contribution rule is computed here.
 */
import { formatDate, formatJour, formatMontant, formatNombre } from "./format";
import type { Evenement, MembreDto, ParticipantProjet, ReglesProjet, TontineDto, TourDto } from "./types";

// ── Amounts, currency, dates ─────────────────────────────────────────

/** Label of the API's currency: the CFA francs (XAF, XOF) read "FCFA", any other code as given. */
export function libelleDevise(devise?: string | null): string {
  const d = (devise ?? "").trim();
  return !d || ["XAF", "XOF", "FCFA"].includes(d.toUpperCase()) ? "FCFA" : d;
}

/** Amount with the group's currency ("5 000 FCFA" for XAF, "5 000 EUR" otherwise). */
export function formatMontantDevise(montant: number, devise?: string | null): string {
  const l = libelleDevise(devise);
  return l === "FCFA" ? formatMontant(montant) : `${formatNombre(montant)} ${l}`;
}

/**
 * Amount typed by the member (digits and spaces), or null when empty, zero, or too large to be sent exactly
 * (beyond Number.MAX_SAFE_INTEGER).
 */
export function lireMontant(saisie: string): number | null {
  const brut = saisie.replace(/[\s\u00a0\u202f]/g, "");
  if (!/^\d+$/.test(brut)) return null;
  const n = Number(brut);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Amount written by the API in an English message ("5,000", "5 000", "12,000.50"), or null. */
function montantDeLApi(texte: string): number | null {
  const t = texte.replace(/[\s\u00a0\u202f]/g, "");
  const n = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? Number(t.replace(/,/g, ""))
    : /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? Number(t.replace(/\./g, "").replace(",", "."))
    : Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export const DATE_INCONNUE = "Date inconnue";
const valide = (d: string | null | undefined): d is string => !!d && !Number.isNaN(new Date(d).getTime());
/** "15 nov. 2026, 10:00", or « Date inconnue » for a missing or unreadable date. */
export const dateSure = (d: string | null | undefined) => (valide(d) ? formatDate(d) : DATE_INCONNUE);
/** "15 nov. 2026", or « Date inconnue ». */
export const jourSur = (d: string | null | undefined) => (valide(d) ? formatJour(d) : DATE_INCONNUE);

// ── Who may declare ──────────────────────────────────────────────────

/** Why the member cannot declare a payment on this project now (French notice), or null when they can. */
export function blocageDeclarationProjet(statutProjet: string, statutParticipant?: string | null): string | null {
  if (statutProjet === "Brouillon") return "Le projet n'est pas encore ouvert : les paiements pourront être déclarés dès son ouverture.";
  if (statutProjet === "Clos") return "Le projet est clos : aucun paiement ne peut plus être déclaré.";
  if (statutProjet === "Annule") return "Le projet est annulé : aucun paiement ne peut être déclaré.";
  if (statutProjet !== "Ouvert") return "Le projet n'accepte pas de paiement pour le moment.";
  return blocageParticipant(statutParticipant, "déclarer un paiement");
}

/** Why the member cannot change their tier now, or null. */
export function blocagePalierProjet(statutProjet: string, statutParticipant?: string | null): string | null {
  if (statutProjet === "Clos" || statutProjet === "Annule") return "Le projet est terminé : le palier ne peut plus changer.";
  if (statutProjet !== "Ouvert" && statutProjet !== "Brouillon") return "Le palier ne peut pas changer pour le moment.";
  return blocageParticipant(statutParticipant, "changer de palier");
}

function blocageParticipant(statut: string | null | undefined, action: string): string | null {
  if (statut === "Suspendu") return `Votre participation est suspendue : vous ne pouvez pas ${action}. Voyez le responsable du projet.`;
  if (statut === "Demissionnaire") return `Vous avez quitté ce projet : vous ne pouvez plus ${action}.`;
  if (statut === "Exclu") return `Vous avez été exclu de ce projet : vous ne pouvez plus ${action}.`;
  return null;
}

/** Why the member cannot declare a contribution in this tontine now (French notice), or null when they can. */
export function blocageDeclarationTontine(statutTontine: string, statutMembre?: string | null): string | null {
  if (statutTontine === "Draft") return "La tontine n'a pas encore démarré : vous pourrez déclarer vos cotisations dès l'ouverture du premier tour.";
  if (statutTontine === "Cancelled") return "La tontine est annulée : aucune cotisation ne peut être déclarée.";
  if (statutTontine === "Suspended") return "La tontine est suspendue : les déclarations reprendront à sa réactivation.";
  if (statutMembre === "suspendu") return "Votre adhésion est suspendue : vous ne pouvez pas déclarer de cotisation. Voyez le responsable de la tontine.";
  if (statutMembre === "adhesion_en_attente") return "Votre adhésion attend l'accord du responsable : vous pourrez déclarer vos cotisations une fois acceptée.";
  return null;
}

/** Payment methods offered when declaring (same as the mobile app). */
export const MOYENS = ["Espèces", "Orange Money", "MTN MoMo", "Virement"] as const;

// ── Collective projects ──────────────────────────────────────────────

/** Amount proposed when declaring: what is due today, else one instalment at the current tier. */
export function montantSuggere(x?: Pick<ParticipantProjet, "resteDuExigible" | "palierActuel"> | null): string {
  return x ? String(x.resteDuExigible > 0 ? x.resteDuExigible : x.palierActuel) : "";
}

/** Tiers a participant may move to: all of them when lowering is allowed, else the current one and above. */
export function paliersProposes(paliers: number[], actuel: number, regles: Pick<ReglesProjet, "baisseAutorisee">): number[] {
  return paliers.filter((p) => regles.baisseAutorisee || p >= actuel);
}

/** What a tier change will do, by the project's rules (shown before confirming, as on the mobile). */
export function porteeChangementPalier(regles: ReglesProjet, actuel: number, nouveau: number, tresorierNom: string): string {
  const baisse = nouveau < actuel;
  const validation = baisse ? regles.baisseSoumiseAValidation : regles.hausseSoumiseAValidation;
  const retro = baisse ? regles.baisseRetroactive : regles.hausseRetroactive;
  const portee = retro
    ? baisse
      ? "Elle s'applique aussi aux échéances passées : l'argent déjà versé sera réparti au nouveau palier."
      : "Elle s'applique aussi aux échéances passées : la différence devient due et sera réglée en premier."
    : "Elle s'applique à partir de la prochaine échéance ; ce qui est déjà versé ne change pas.";
  return `Passer de ${formatMontant(actuel)} à ${formatMontant(nouveau)} par échéance. ${portee}`
    + (validation ? ` Le trésorier (${tresorierNom}) doit valider ce changement.` : "");
}

/** The project's rules for tier changes, in one sentence. */
export function reglesPalier(r: ReglesProjet): string {
  const hausse = `Hausse : ${r.hausseSoumiseAValidation ? "validée par le trésorier" : "immédiate"}`
    + (r.hausseRetroactive ? ", anciennes échéances complétées." : ", à partir de la prochaine échéance.");
  const baisse = r.baisseAutorisee
    ? ` Baisse : ${r.baisseSoumiseAValidation ? "validée par le trésorier" : "immédiate"}`
      + (r.baisseRetroactive ? ", appliquée aux échéances passées." : ", sans toucher à ce qui est déjà versé.")
    : " Baisse non autorisée dans ce projet.";
  return hausse + baisse;
}

export type FiltreMembres = "tous" | "retard" | "ajour";

/** Participants matching the search and the filter, those who owe the most first, then by name. */
export function filtrerParticipants<T extends Pick<ParticipantProjet, "nom" | "resteDuExigible">>(
  liste: T[], recherche: string, filtre: FiltreMembres,
): T[] {
  const q = sansAccents(recherche.trim());
  return liste
    .filter((x) => !q || sansAccents(x.nom).includes(q))
    .filter((x) => filtre === "tous" || (filtre === "retard" ? x.resteDuExigible > 0 : x.resteDuExigible === 0))
    .sort((a, b) => b.resteDuExigible - a.resteDuExigible || a.nom.localeCompare(b.nom, "fr"));
}

export const STATUT_PARTICIPANT: Record<string, string> = {
  Actif: "Actif", Suspendu: "Suspendu", Demissionnaire: "Démissionnaire", Exclu: "Exclu",
};

/** "Import du registre · OM" → "OM"; any other proof as entered. */
export const moyenAffiche = (preuve: string) => preuve.replace(/^Import du registre · /, "");

// ── Tontines ─────────────────────────────────────────────────────────

/** The caller's own membership in the tontine (linked account), if any. */
export function monMembre(t: TontineDto | null | undefined, utilisateurId: string): MembreDto | undefined {
  return utilisateurId ? t?.membres.find((m) => m.utilisateurId === utilisateurId) : undefined;
}

export const tourOuvert = (t: TontineDto | null | undefined): TourDto | undefined => t?.tours.find((x) => x.status === "Ouvert");

/** Members by rank of beneficiary, those without a rank last, then by name. */
export function trierParRang<T extends Pick<MembreDto, "rang" | "nom">>(membres: T[]): T[] {
  const r = (m: T) => (m.rang && m.rang > 0 ? m.rang : Number.POSITIVE_INFINITY);
  return [...membres].sort((a, b) => (r(a) === r(b) ? 0 : r(a) < r(b) ? -1 : 1) || a.nom.localeCompare(b.nom, "fr"));
}

/** A round the member can still declare a payment for, with what remains to pay on it (FCFA). */
export type TourDu = TourDto & { reste: number; enCours: boolean };

/**
 * Rounds a member can declare a payment for, read from the server's remainders (after the surplus carry-over):
 * the open round while it is not covered, then the past rounds still owed. A round with nothing left is never
 * offered. Same reading as the mobile app.
 */
export function toursDus(t: TontineDto | null | undefined, m: MembreDto | null | undefined): TourDu[] {
  if (!t || !m || m.statut === "suspendu" || m.statut === "adhesion_en_attente") return [];
  const dus: TourDu[] = [];
  const ouvert = tourOuvert(t);
  const nonDuOuvert = m.statut === "non_du" || m.statut === "beneficiaire";
  const resteOuvert = m.resteTour ?? (m.statut === "a_payer" || m.statut === "en_retard" ? t.montantCotisation : 0);
  if (ouvert && !nonDuOuvert && resteOuvert > 0) dus.push({ ...ouvert, reste: resteOuvert, enCours: true });
  const impayes = m.toursImpayes ?? [];
  const restes = m.restesImpayes?.length === impayes.length ? m.restesImpayes : undefined;
  const vus = new Set<number>();
  impayes.forEach((n, i) => {
    const tour = t.tours.find((x) => x.numero === n);
    if (!tour || tour.status === "Ouvert" || vus.has(n)) return;
    vus.add(n);
    dus.push({ ...tour, reste: restes?.[i] ?? t.montantCotisation, enCours: false });
  });
  return dus.filter((x) => x.reste > 0);
}

/** Badge status of one of my payments (GET /membres/moi/versements: EnAttente | Confirme | Echoue). */
export function statutVersementMoi(statut: string): string {
  return statut === "Confirme" ? "confirme" : statut === "EnAttente" ? "en_attente" : statut === "Echoue" || statut === "Rejete" ? "rejete" : statut;
}

// ── Governance ───────────────────────────────────────────────────────

export const MODE_VOTE: Record<string, string> = {
  MajoriteDesVotants: "majorité des votants",
  MajoriteDesMembres: "majorité de tous les membres",
  DeuxTiersDesMembres: "deux tiers de tous les membres",
};

/** How a vote is adopted, in French; a mode this page does not know reads as the group's rule. */
export function libelleModeVote(mode: string | null | undefined): string {
  return (mode && MODE_VOTE[mode]) || "majorité fixée par les règles du groupe";
}

/** Whether a vote on the responsable is open (the API refuses a second one). */
export function voteResponsableOuvert(votes: { statut: string; objet?: string }[]): boolean {
  return votes.some((v) => v.statut === "Ouvert" && (!v.objet || v.objet === "ChangementResponsable"));
}

export const CATEGORIES: { cle: string; label: string }[] = [
  { cle: "", label: "Tout" },
  { cle: "seances", label: "Séances" },
  { cle: "votes", label: "Votes" },
  { cle: "gouvernance", label: "Bureau" },
  { cle: "paiements", label: "Paiements" },
  { cle: "paliers", label: "Paliers" },
  { cle: "depenses", label: "Dépenses" },
  { cle: "membres", label: "Membres" },
  { cle: "projet", label: "Projet" },
];

/** Events grouped by month ("Novembre 2026"), in the order received (newest first). */
export function grouperParMois(evenements: Evenement[]): { mois: string; items: Evenement[] }[] {
  const groupes = new Map<string, Evenement[]>();
  for (const e of evenements) {
    const cle = valide(e.horodatage)
      ? new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(e.horodatage)) : DATE_INCONNUE;
    groupes.set(cle, [...(groupes.get(cle) ?? []), e]);
  }
  return [...groupes].map(([mois, items]) => ({ mois: mois.charAt(0).toUpperCase() + mois.slice(1), items }));
}

export function sansAccents(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// ── API errors in French ─────────────────────────────────────────────

const ERREURS: Record<string, string> = {
  "Choose the member who paid.": "Indiquez le membre qui a payé.",
  "Choose the participant who paid.": "Indiquez le participant qui a payé.",
  "You can only declare your own payments.": "Vous ne pouvez déclarer que vos propres paiements.",
  "Give the payment method or a receipt reference.": "Indiquez le moyen de paiement ou une référence de reçu.",
  "Only an active member can pay a contribution.": "Seul un membre actif peut payer une cotisation.",
  "Member not found in this tontine.": "Vous n'êtes pas membre de cette tontine.",
  "Round not found in this tontine.": "Ce tour n'existe pas dans cette tontine.",
  "Tontine not found.": "Tontine introuvable.",
  "Payments are only possible on an open project.": "Le projet n'est pas ouvert : aucun paiement ne peut être déclaré.",
  "Amount must be greater than zero.": "Le montant doit être supérieur à zéro.",
  "This tier is not offered by the project.": "Ce palier n'est pas proposé par le projet.",
  "This is already the participant's tier.": "C'est déjà votre palier.",
  "Lowering the tier is not allowed in this project.": "La baisse de palier n'est pas autorisée dans ce projet.",
  "No instalment left: the tier can no longer change.": "Plus aucune échéance à venir : le palier ne peut plus changer.",
  "Only a participant can change their tier.": "Seul un participant du projet peut changer son palier.",
  "The project is closed.": "Le projet est clos.",
  "Participant not found.": "Participant introuvable.",
  "A vote on the responsable is already open.": "Un vote sur le responsable est déjà en cours.",
  "Only a member can propose a vote.": "Seul un membre du groupe peut proposer un vote.",
  "Only the members at the opening of the vote can vote.": "Seuls les membres présents à l'ouverture du vote votent.",
  "This vote is closed.": "Ce vote est clos.",
  "The candidate must be a member of the group.": "Le candidat doit être membre du groupe.",
  "This person is already the responsable.": "Cette personne est déjà responsable.",
  "Forbidden": "Accès refusé.",
};

/** "5,000" + "XAF" → "5 000 FCFA"; the text as written when the amount cannot be read. */
function montantTraduit(montant: string, devise: string): string {
  const n = montantDeLApi(montant);
  return n === null ? `${montant.trim()} ${devise}` : formatMontantDevise(n, devise);
}

/**
 * The API's refusal in French: known messages translated, the partial and over-payment refusals rebuilt with
 * their amounts, a French message kept as is; anything else gives the fallback (a French sentence).
 */
export function messageErreur(erreur: unknown, defaut: string): string {
  const m = typeof erreur === "string" ? erreur.trim() : "";
  if (!m) return defaut;
  if (ERREURS[m]) return ERREURS[m];
  const partiel = /^Partial payments are not allowed: at least ([\d.,\s  ]+) (\w+) is expected \(instalment (\d+)\)\.$/.exec(m);
  if (partiel) return `Les paiements partiels ne sont pas autorisés : au moins ${montantTraduit(partiel[1], partiel[2])} sont attendus (échéance ${partiel[3]}).`;
  const trop = /^Overpayment is not allowed: at most ([\d.,\s  ]+) (\w+) can be received now\.$/.exec(m);
  if (trop) return `Le trop-perçu n'est pas accepté : au plus ${montantTraduit(trop[1], trop[2])} peuvent être reçus maintenant.`;
  // Messages already written in French by the API (accents, or common French words).
  if (/[àâçéèêëîïôûùüœ]/i.test(m) || /\b(le|la|les|du|des|une?|est|pas|vous)\b/i.test(m)) return m;
  return defaut;
}

/** The error of a failed call to a Next route, in French. */
export async function erreurDeReponse(res: Response, defaut: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && !data?.error) return "Accès refusé.";
  return messageErreur(data?.error, defaut);
}
