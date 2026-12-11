"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Card, EmptyState, Icon, PageHeader } from "@/components/ui";
import Pagination from "@/components/Pagination";
import { formatJour } from "@/lib/format";
import {
  accesApresCreation, corpsCreation, erreurCreation, erreurReinitialisation, libelleRole, messageErreur, ROLES,
  sessionTerminee, type AccesProvisoire, type CompteAdmin, type PageComptes,
} from "@/lib/comptes";

const RETOUR_LOGIN = "/login?callbackUrl=%2Fadmin%2Fcomptes";

/** The API ended this admin's session: back to the login, then to this page. */
function versLaConnexion() {
  window.location.assign(RETOUR_LOGIN);
}

async function envoyer(url: string, method: "POST" | "PUT", body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (sessionTerminee(res.status)) versLaConnexion();
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

export default function ComptesAdmin({ moi }: { moi: string }) {
  const [donnees, setDonnees] = useState<PageComptes | null>(null);
  const [erreurListe, setErreurListe] = useState("");
  const [page, setPage] = useState(1);
  const [saisie, setSaisie] = useState("");
  const [recherche, setRecherche] = useState("");
  const [creation, setCreation] = useState(false);
  const [acces, setAcces] = useState<AccesProvisoire | null>(null);
  const [message, setMessage] = useState("");
  // Only the answer of the latest list request is shown (an older one may arrive after it).
  const derniere = useRef(0);

  // The search is sent 300 ms after the last key, from the first page.
  useEffect(() => {
    const t = setTimeout(() => { setRecherche(saisie.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [saisie]);

  // A success message belongs to the list it was shown with.
  useEffect(() => { setMessage(""); }, [page, recherche]);

  const charger = useCallback(async () => {
    const numero = ++derniere.current;
    setErreurListe("");
    try {
      const q = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (recherche) q.set("recherche", recherche);
      const res = await fetch(`/api/admin/utilisateurs?${q}`);
      const data = await res.json().catch(() => ({}));
      if (numero !== derniere.current) return;
      if (sessionTerminee(res.status)) { versLaConnexion(); return; }
      if (!res.ok) { setErreurListe(messageErreur(res.status, data)); return; }
      setDonnees(data as PageComptes);
    } catch {
      if (numero === derniere.current) setErreurListe(messageErreur(0, null));
    }
  }, [page, recherche]);
  useEffect(() => { charger(); }, [charger]);

  function montrerAcces(a: AccesProvisoire) {
    setMessage("");
    setAcces(a);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <>
      <PageHeader eyebrow="Plateforme" title="Comptes"
        subtitle="Créez les comptes, redonnez un accès à un membre qui a oublié son mot de passe, changez les rôles."
        actions={!creation && (
          <button className="btn-primary" onClick={() => { setCreation(true); setAcces(null); }} data-testid="nouveau-compte">
            <Icon name="plus" /> Nouveau compte
          </button>
        )} />

      {acces && <AccesUnique acces={acces} onFermer={() => setAcces(null)} />}
      {message && <div className="notice-ok" role="status">{message}</div>}

      {creation && (
        <FormulaireCreation
          onAnnuler={() => setCreation(false)}
          onCree={(a) => { setCreation(false); if (a) montrerAcces(a); charger(); }} />
      )}

      <Card bodyClassName="" title="Tous les comptes"
        subtitle={donnees ? `${donnees.totalCount} compte(s)${recherche ? " trouvés" : ""}.` : undefined}
        actions={
          <input type="search" aria-label="Rechercher un compte" placeholder="Nom ou téléphone" value={saisie}
            onChange={(e) => setSaisie(e.target.value)} className="input h-9 w-full sm:w-64" maxLength={100} />
        }>
        <div className="mt-4 border-t border-line">
          {erreurListe ? (
            <div className="p-5"><div className="notice-err" role="alert">{erreurListe}</div></div>
          ) : donnees === null ? (
            <p className="text-center text-muted py-8">Chargement…</p>
          ) : donnees.items.length === 0 ? (
            <EmptyState icon="users" title={recherche ? "Aucun compte ne correspond" : "Aucun compte"} />
          ) : (
            <ul className="divide-y divide-line" data-testid="liste-comptes">
              {donnees.items.map((c) => (
                <LigneCompte key={c.id} compte={c} estMoi={c.id === moi}
                  onAcces={(a) => { montrerAcces(a); charger(); }}
                  onFait={(m) => { setAcces(null); setMessage(m); charger(); }} />
              ))}
            </ul>
          )}
        </div>
        {donnees && (
          <div className="px-5 md:px-6 border-t border-line">
            <Pagination page={page} totalPages={donnees.totalPages} onPageChange={setPage} />
          </div>
        )}
      </Card>
    </>
  );
}

/** The provisional password, shown once: to give to the member, who must change it at the next login. */
function AccesUnique({ acces, onFermer }: { acces: AccesProvisoire; onFermer: () => void }) {
  const [copie, setCopie] = useState(false);
  async function copier() {
    try { await navigator.clipboard.writeText(acces.motDePasse); setCopie(true); } catch { setCopie(false); }
  }
  return (
    <section className="card card-pad space-y-3 border-brand/40" data-testid="acces-unique">
      {/* Announced to screen readers: the sentence only, never the password itself. */}
      <p className="text-[14px] text-ink" role="status" aria-live="polite">
        {acces.quoi === "creation" ? "Compte créé pour " : "Mot de passe réinitialisé pour "}
        <strong>{acces.nom}</strong> <span className="num text-ink-2">({acces.telephone})</span>.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="num rounded-lg bg-surface-2 px-3 py-2 text-[18px] font-semibold tracking-wider text-ink break-all"
          data-testid="mot-de-passe-provisoire">{acces.motDePasse}</code>
        <button className="btn-secondary btn-sm" onClick={copier}>{copie ? "Copié" : "Copier"}</button>
      </div>
      <p className="text-[12.5px] text-ink-2">
        Notez-le et remettez-le au membre : il ne sera plus affiché. Il devra choisir son propre mot de passe à la
        prochaine connexion{acces.quoi === "reinitialisation" ? " ; ses anciennes sessions sont fermées" : ""}.
      </p>
      <button className="btn-primary btn-sm" onClick={onFermer}>J&apos;ai noté le mot de passe</button>
    </section>
  );
}

function FormulaireCreation({ onAnnuler, onCree }: { onAnnuler: () => void; onCree: (a: AccesProvisoire | null) => void }) {
  const [nom, setNom] = useState("");
  const [telephone, setTelephone] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [role, setRole] = useState<string>("Membre");
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);

  async function soumettre(e: React.FormEvent) {
    e.preventDefault();
    setErreur("");
    const formulaire = { nom, telephone, motDePasse, role };
    const locale = erreurCreation(formulaire);
    if (locale) { setErreur(locale); return; }
    const corps = corpsCreation(formulaire);
    setEnvoi(true);
    const r = await envoyer("/api/admin/utilisateurs", "POST", corps);
    setEnvoi(false);
    if (!r.ok) { setErreur(messageErreur(r.status, r.data as { error?: string })); return; }
    onCree(accesApresCreation(corps, r.data));
  }

  return (
    <Card title="Nouveau compte" subtitle="Le compte est actif tout de suite ; son titulaire choisira son mot de passe à la première connexion.">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={soumettre} noValidate>
        {erreur && <div className="notice-err sm:col-span-2" role="alert">{erreur}</div>}
        <div>
          <label htmlFor="c-nom" className="label">Nom complet</label>
          <input id="c-nom" className="input" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={100} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="c-tel" className="label">Téléphone</label>
          <input id="c-tel" className="input num" inputMode="tel" placeholder="6 70 00 00 00" value={telephone}
            onChange={(e) => setTelephone(e.target.value)} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="c-role" className="label">Rôle</label>
          <select id="c-role" className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map((r) => <option key={r} value={r}>{libelleRole(r)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="c-mdp" className="label">Mot de passe provisoire (facultatif)</label>
          <input id="c-mdp" className="input" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)}
            autoComplete="new-password" placeholder="Laissé vide : généré" aria-describedby="c-mdp-aide" />
          <p id="c-mdp-aide" className="mt-1.5 text-[12px] text-muted">Au moins 8 caractères, avec une majuscule, une minuscule et un chiffre.</p>
        </div>
        <div className="sm:col-span-2 flex flex-wrap gap-2">
          <button type="submit" className="btn-primary" disabled={envoi}>{envoi ? "Création…" : "Créer le compte"}</button>
          <button type="button" className="btn-secondary" onClick={onAnnuler}>Annuler</button>
        </div>
      </form>
    </Card>
  );
}

/** One account: who, state, and the actions (reset, role, activate/deactivate). */
function LigneCompte({ compte, estMoi, onAcces, onFait }: {
  compte: CompteAdmin; estMoi: boolean; onAcces: (a: AccesProvisoire) => void; onFait: (message: string) => void;
}) {
  const [panneau, setPanneau] = useState<"aucun" | "reinitialiser" | "role">("aucun");
  const [motDePasse, setMotDePasse] = useState("");
  const [role, setRole] = useState(compte.role);
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const base = `/api/admin/utilisateurs/${compte.id}`;

  function ouvrir(p: typeof panneau) {
    setErreur(""); setMotDePasse(""); setRole(compte.role);
    setPanneau((actuel) => (actuel === p ? "aucun" : p));
  }

  async function reinitialiser(e: React.FormEvent) {
    e.preventDefault();
    const locale = erreurReinitialisation(motDePasse);
    if (locale) { setErreur(locale); return; }
    if (estMoi && !window.confirm("Réinitialiser votre propre mot de passe ? Votre session sera fermée et vous devrez vous reconnecter avec le mot de passe provisoire.")) return;
    setEnvoi(true);
    const r = await envoyer(`${base}/reinitialiser-mot-de-passe`, "POST", motDePasse ? { motDePasse } : {});
    setEnvoi(false);
    if (!r.ok || typeof r.data.motDePasse !== "string") { setErreur(messageErreur(r.status, r.data as { error?: string })); return; }
    setPanneau("aucun"); setMotDePasse("");
    onAcces({ nom: compte.nom, telephone: compte.telephone, motDePasse: r.data.motDePasse, quoi: "reinitialisation" });
  }

  async function changerRole(e: React.FormEvent) {
    e.preventDefault();
    if (role === compte.role) { setPanneau("aucun"); return; }
    const question = estMoi
      ? `Passer votre propre compte en ${libelleRole(role).toLowerCase()} ? Vous perdrez l'accès à l'administration et votre session sera fermée.`
      : `Passer ${compte.nom} en ${libelleRole(role).toLowerCase()} ? Ses sessions seront fermées.`;
    if (!window.confirm(question)) return;
    setEnvoi(true);
    const r = await envoyer(`${base}/role`, "PUT", { nouveauRole: role });
    setEnvoi(false);
    if (!r.ok) { setErreur(messageErreur(r.status, r.data as { error?: string })); return; }
    setPanneau("aucun");
    onFait(`${compte.nom} est maintenant ${libelleRole(role).toLowerCase()}.`);
  }

  async function basculerActivation() {
    const actif = !compte.estActif;
    const question = estMoi
      ? "Désactiver votre propre compte ? Vous ne pourrez plus vous connecter et votre session sera fermée."
      : `Désactiver le compte de ${compte.nom} ? Il ne pourra plus se connecter et ses sessions seront fermées.`;
    if (!actif && !window.confirm(question)) return;
    setErreur("");
    setEnvoi(true);
    const r = await envoyer(`${base}/actif`, "PUT", { actif });
    setEnvoi(false);
    if (!r.ok) { setErreur(messageErreur(r.status, r.data as { error?: string })); return; }
    onFait(actif ? `Le compte de ${compte.nom} est réactivé.` : `Le compte de ${compte.nom} est désactivé.`);
  }

  return (
    <li className="px-5 md:px-6 py-4 space-y-3" data-testid="compte">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-ink break-words">
            {compte.nom}
            {estMoi && <span className="ml-2 text-[12px] font-normal text-muted" data-testid="moi">(vous)</span>}
          </p>
          <p className="text-[13px] text-ink-2 num">{compte.telephone}</p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="inline-flex items-center rounded-full bg-surface-2 px-2 h-6 text-[12px] font-medium text-ink-2">{libelleRole(compte.role)}</span>
            {compte.estActif ? <Badge status="Active" label="Actif" /> : <Badge status="Suspended" label="Désactivé" />}
            {compte.doitChangerMotDePasse && <Badge status="en_attente" label="Mot de passe à changer" />}
            <span className="text-[12px] text-muted">Créé le {formatJour(compte.createdAt)}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 md:justify-end">
          <button className="btn-secondary btn-sm" onClick={() => ouvrir("reinitialiser")} aria-expanded={panneau === "reinitialiser"} disabled={envoi}>
            <Icon name="key" /> Réinitialiser
          </button>
          <button className="btn-secondary btn-sm" onClick={() => ouvrir("role")} aria-expanded={panneau === "role"} disabled={envoi}>
            Rôle
          </button>
          <button className={compte.estActif ? "btn-danger btn-sm" : "btn-secondary btn-sm"} onClick={basculerActivation} disabled={envoi}>
            {compte.estActif ? "Désactiver" : "Réactiver"}
          </button>
        </div>
      </div>

      {erreur && <div className="notice-err" role="alert">{erreur}</div>}

      {panneau === "reinitialiser" && (
        <form className="rounded-lg border border-line bg-surface-2/50 p-4 space-y-3" onSubmit={reinitialiser} noValidate>
          <p className="text-[13px] text-ink-2">
            Un nouveau mot de passe provisoire remplace l&apos;actuel ; toutes les sessions de ce compte sont fermées.
          </p>
          <div>
            <label htmlFor={`r-${compte.id}`} className="label">Mot de passe provisoire (facultatif)</label>
            <input id={`r-${compte.id}`} className="input" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)}
              autoComplete="new-password" placeholder="Laissé vide : généré" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary btn-sm" disabled={envoi}>{envoi ? "Réinitialisation…" : "Réinitialiser le mot de passe"}</button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPanneau("aucun")}>Annuler</button>
          </div>
        </form>
      )}

      {panneau === "role" && (
        <form className="rounded-lg border border-line bg-surface-2/50 p-4 flex flex-wrap items-end gap-3" onSubmit={changerRole}>
          <div className="w-full sm:w-56">
            <label htmlFor={`role-${compte.id}`} className="label">Rôle</label>
            <select id={`role-${compte.id}`} className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              {ROLES.map((r) => <option key={r} value={r}>{libelleRole(r)}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary btn-sm" disabled={envoi}>Enregistrer</button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPanneau("aucun")}>Annuler</button>
          </div>
        </form>
      )}
    </li>
  );
}
