// ── API response types matching the ASP.NET API DTOs ──────────────────

export interface TontineDto {
  id: string;
  nom: string;
  description: string;
  montantCotisation: number;
  /** Currency of the contribution (XAF shown as FCFA) */
  devise?: string;
  periodicite: string;
  maxMembres: number;
  status: string;
  membres: MembreDto[];
  tours: TourDto[];
  createdAt: string;
  adhesionEnCours?: "Interdite" | "AvecValidation" | "Libre";
  rattrapageAdhesionTardive?: boolean;
  /** Roles of the caller on this tontine (bureau's dashboard only) */
  mesRoles?: RoleBureau[];
}

export type RoleBureau = "responsable" | "tresorier" | "admin";

export interface MembreDto {
  id: string;
  nom: string;
  telephone?: string;
  statut: string;
  utilisateurId?: string;
  rang?: number;
  /** Arrears for earlier rounds (FCFA) */
  resteDu?: number;
  toursImpayes?: number[];
  /** Remainder of each round in toursImpayes (same order), FCFA */
  restesImpayes?: number[] | null;
  /** Still to collect on the open round (contribution − validated − pending), FCFA */
  resteTour?: number;
  /** Declared on the open round and waiting for validation, FCFA */
  enAttenteTour?: number;
  /** Validated surplus beyond every round owed so far: it will cover the next rounds, FCFA */
  avance?: number;
  /** All the member's money waiting for validation (any round), FCFA */
  enAttenteTotal?: number;
  /** Part of the pending money beyond what the rounds still owe, FCFA */
  enAttenteExcedent?: number;
  /** Validated money carried into the open round from other rounds' surplus, FCFA */
  reporteTour?: number;
  /** Pending money on the open round beyond what it still owes, FCFA */
  enAttenteExcedentTour?: number;
}

export interface TourDto {
  id: string;
  numero: number;
  beneficiaire?: MembreDto;
  status: string;
  dateOuverture: string;
  dateCloture?: string;
  dateLimite?: string;
  /** Totals from the shared rule, over the members owing the round (same as /tours/actuel) */
  montantCollecte?: number;
  montantAttendu?: number;
  nombreAttendus?: number;
  nombrePayes?: number;
}

export interface VersementDto {
  id: string;
  montant: number;
  payeurId: string;
  payeurNom: string;
  tourId: string;
  status: string;
  dateCreation: string;
  tourNumero?: number | null;
  reference?: string | null;
  dateConfirmation?: string | null;
}

export interface AuditEntryDto {
  id: string;
  action: string;
  acteurId: string;
  acteurNom?: string;
  timestamp: string;
  payload: string;
  hash: string;
}

export interface AuditEntriesResult {
  entries: AuditEntryDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  chaineValide?: boolean;
}

// ── Admin metrics ──────────────────────────────────────────────────────

export interface AdminMetrics {
  tontinesActives: number;
  totalMembres: number;
  volumeFcfaSemaine: number;
  smsEnvoyesSemaine: number;
  smsEchecsSemaine: number;
  tauxErreurApi: number;
  alertes: AlerteDto[];
  projetsOuverts: number;
}

/** A collective project in the admin list (no personal data). */
export interface ProjetAdminItem {
  id: string;
  nom: string;
  statut: string;
  participantsCount: number;
  objectif: number;
  totalCollecte: number;
  progression: number;
  dateDebut: string;
  createdAt: string;
}

export interface AlerteDto {
  id: string;
  type: string;
  message: string;
  severity: "info" | "warning" | "critical";
  timestamp: string;
  resolved: boolean;
}

// ── Paginated response ─────────────────────────────────────────────────

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ── Auth ────────────────────────────────────────────────────────────────

export interface AuthResult {
  utilisateurId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
}

export type UserRole = "Membre" | "Gestionnaire" | "Admin";

// ── Projets collectifs ─────────────────────────────────────────────

export interface ProjetResume {
  id: string;
  nom: string;
  statut: string;
  role: "gestionnaire" | "participant";
  objectif: number;
  totalCollecte: number;
  progression: number;
  participants: number;
  monPalier: number | null;
  monResteDu: number | null;
  dateDebut: string;
}

export interface EcheanceProjet {
  numero: number;
  date: string;
  palier: number;
  paye: number;
  reste: number;
  statut: "soldee" | "partielle" | "en_retard" | "a_venir";
}

export interface ReglesProjet {
  paiementPartielAutorise: boolean;
  tropPercu: "Reporter" | "Refuser";
  hausseRetroactive: boolean;
  hausseSoumiseAValidation: boolean;
  baisseAutorisee: boolean;
  baisseSoumiseAValidation: boolean;
  baisseRetroactive: boolean;
  rattrapageAdhesionTardive: boolean;
}

export interface ParticipantProjet {
  id: string;
  nom: string;
  palierActuel: number;
  palierDemande: number | null;
  totalPaye: number;
  engagementTotal: number;
  resteDuExigible: number;
  avance: number;
  dateAdhesion: string;
  echeances: EcheanceProjet[] | null;
  utilisateurId?: string | null;
  statut?: "Actif" | "Suspendu" | "Demissionnaire" | "Exclu";
}

export interface PaiementProjet {
  id: string;
  participantId: string;
  participantNom: string;
  montant: number;
  preuve: string;
  reference: string | null;
  statut: "en_attente" | "valide" | "rejete";
  saisiLe: string;
  decideLe: string | null;
  motif: string | null;
  saisiParNom?: string | null;
  decideParNom?: string | null;
}

export interface DepenseProjet {
  id: string;
  libelle: string;
  montant: number;
  justificatif: string;
  statut: "en_attente" | "valide" | "rejete";
  proposeeLe: string;
  decideeLe: string | null;
  motif: string | null;
}

export interface ProjetDetails {
  id: string;
  nom: string;
  description: string | null;
  objectif: number;
  devise: string;
  paliers: number[];
  periodicite: string;
  dateDebut: string;
  nombreEcheances: number;
  echeancier: string[];
  statut: "Brouillon" | "Ouvert" | "Clos" | "Annule";
  role: "gestionnaire" | "participant";
  monParticipantId: string | null;
  totalCollecte: number;
  totalDepense: number;
  solde: number;
  progression: number;
  journalValide: boolean | null;
  codeInvitationExpireLe: string | null;
  regles: ReglesProjet;
  participants: ParticipantProjet[];
  paiements: PaiementProjet[];
  depenses: DepenseProjet[];
  journal: { sequence: number; action: string; acteur: string; horodatage: string; hash: string }[] | null;
  /** Caller's roles in the project bureau: responsable runs it, trésorier validates. */
  mesRoles?: string[];
  bureau?: { responsableId: string; responsableNom: string; tresorierId: string; tresorierNom: string };
}

// ── Espace membre ──────────────────────────────────────────────────

/** GET /tontines/mes-tontines item: tontines the caller runs or has joined. */
export interface TontineResume {
  id: string;
  name: string;
  description: string | null;
  contributionAmount: number;
  currency: string;
  periodicity: string;
  status: string;
  maxMembers: number;
  currentMemberCount: number;
  gestionnaireId: string;
  createdAt: string;
}

/** GET /membres/moi/versements item. Statut: EnAttente | Confirme | Echoue. */
export interface VersementMoi {
  id: string;
  tontineId: string;
  payeurId: string;
  tourId: string;
  montant: number;
  devise: string;
  statut: string;
  referenceExterne: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export type ModeVote = "MajoriteDesVotants" | "MajoriteDesMembres" | "DeuxTiersDesMembres";

export interface MembreGroupe {
  utilisateurId: string;
  nom: string;
  actif: boolean;
  roles: string[];
}

export interface Vote {
  id: string;
  objet: string;
  candidatId: string;
  candidatNom: string;
  proposeParNom: string;
  ouvertLe: string;
  fermeLe: string;
  statut: "Ouvert" | "Adopte" | "Rejete";
  pour: number;
  contre: number;
  electeurs: number;
  monVote: boolean | null;
  peutVoter: boolean;
  mode: ModeVote;
  quorumPourcent: number;
  closLe: string | null;
}

export interface Seance {
  id: string;
  date: string;
  titre: string;
  lieu: string | null;
  presents: string[];
  ordreDuJour: string | null;
  compteRendu: string;
  decisions: string[];
  auteurNom: string;
  redigeeLe: string;
}

/** GET /{projets|tontines}/{id}/gouvernance: bureau, votes and séances, readable by every member. */
export interface Gouvernance {
  type: string;
  groupeId: string;
  groupeNom: string;
  bureau: { responsableId: string; responsableNom: string; tresorierId: string; tresorierNom: string };
  regles: { modeVote: ModeVote; quorumPourcent: number; dureeVoteJours: number };
  mesRoles: string[];
  membres: MembreGroupe[];
  votes: Vote[];
  seances: Seance[];
  journalValide: boolean;
}

export type CategorieEvenement = "paiements" | "paliers" | "depenses" | "membres" | "gouvernance" | "votes" | "seances" | "projet";

/** GET /{projets|tontines}/{id}/chronologie item, newest first. */
export interface Evenement {
  horodatage: string;
  categorie: CategorieEvenement;
  action: string;
  resume: string;
  acteurNom: string;
  participantId: string | null;
  source: string;
  sequence: number;
}
