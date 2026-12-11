"use client";

/**
 * Governance of a group (collective project or tontine) as every member sees it: the bureau, the votes (a
 * member votes and may propose a new responsable), the séance reports (any member writes one) and the
 * history. Naming the trésorier and the other bureau actions stay in the bureau's space.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge, Card, EmptyState, Icon } from "@/components/ui";
import {
  CATEGORIES, dateSure, erreurDeReponse, grouperParMois, jourSur, libelleModeVote, sansAccents, voteResponsableOuvert,
} from "@/lib/membre";
import type { Evenement, Gouvernance, Vote } from "@/lib/types";
import { AvisErreur, AvisMessage, Puces, SERVEUR_INJOIGNABLE, VoirPlus, type Message } from "./commun";

/** The group's governance, from `${base}/gouvernance` (base: /api/projets/<id> or /api/membre/tontines/<id>). */
export function useGouvernance(base: string) {
  const [g, setG] = useState<Gouvernance | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const charger = useCallback(async () => {
    const defaut = "Le bureau et les votes n'ont pas pu être chargés.";
    try {
      const res = await fetch(`${base}/gouvernance`);
      if (!res.ok) { setErreur(await erreurDeReponse(res, defaut)); return; }
      const data = (await res.json()) as Gouvernance;
      if (!data?.bureau || !Array.isArray(data.votes) || !Array.isArray(data.seances) || !Array.isArray(data.membres)) {
        setErreur(defaut);
        return;
      }
      setG(data); setErreur(null);
    } catch {
      // Network failure, or a body that is not JSON (proxy error page): never stay on « Chargement… ».
      setErreur(SERVEUR_INJOIGNABLE);
    }
  }, [base]);
  useEffect(() => { void charger(); }, [charger]);
  return { g, setG, erreur, recharger: charger };
}

/** One bureau seat: its holder and what the seat does (valid <dl>: only dt and dd in the group). */
function PosteBureau({ poste, nom, role }: { poste: string; nom: string; role: string }) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
      <dt className="text-ink-2">{poste}</dt>
      <dd className="font-medium text-ink text-right break-words min-w-0">{nom}</dd>
      <dd className="col-span-2 text-[12.5px] text-muted">{role}</dd>
    </div>
  );
}

function Barre({ valeur, total, couleur }: { valeur: number; total: number; couleur: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-surface-2 overflow-hidden">
      <div className={`h-full rounded-full ${couleur}`} style={{ width: `${total ? Math.min(100, (valeur / total) * 100) : 0}%` }} />
    </div>
  );
}

export function BureauEtVotes({ base, g, setG }: { base: string; g: Gouvernance; setG: (g: Gouvernance) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [candidat, setCandidat] = useState("");
  const [proposer, setProposer] = useState(false);
  const voteEnCours = voteResponsableOuvert(g.votes);

  const ouverts = g.votes.filter((v) => v.statut === "Ouvert");
  const clos = g.votes.filter((v) => v.statut !== "Ouvert");
  const actifs = g.membres.filter((m) => m.actif);
  const candidats = actifs.filter((m) => m.utilisateurId !== g.bureau.responsableId);

  async function agir(cle: string, chemin: string, corps: unknown, ok: string) {
    setBusy(cle);
    setMessage(null);
    try {
      const res = await fetch(`${base}${chemin}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      if (!res.ok) { setMessage({ ok: false, text: await erreurDeReponse(res, "Action impossible.") }); return false; }
      setG(await res.json());
      setMessage({ ok: true, text: ok });
      return true;
    } catch {
      setMessage({ ok: false, text: SERVEUR_INJOIGNABLE });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const voter = (v: Vote, pour: boolean) =>
    agir(v.id, `/votes/${v.id}`, { pour }, pour ? "Vous avez voté pour." : "Vous avez voté contre.");

  return (
    <div className="space-y-4">
      <AvisMessage message={message} testId="message-gouvernance" />
      <Card title="Bureau">
        <dl className="divide-y divide-line" data-testid="bureau">
          <PosteBureau poste="Responsable" nom={g.bureau.responsableNom}
            role="Gère le groupe, les membres et les règles ; propose les dépenses. Change uniquement par un vote." />
          <PosteBureau poste="Trésorier" nom={g.bureau.tresorierNom}
            role="Valide les paiements déclarés, les changements de palier et les dépenses." />
        </dl>
      </Card>

      <Card title={`Votes en cours (${ouverts.length})`}
        actions={candidats.length > 0 && !voteEnCours ? <button type="button" className="btn-secondary btn-sm" onClick={() => setProposer((x) => !x)}>
          Proposer un nouveau responsable</button> : undefined}>
        {voteEnCours && (
          <p className="mb-3 text-[12.5px] text-muted" data-testid="proposition-impossible">
            Un vote sur le responsable est déjà en cours : une nouvelle proposition sera possible à sa clôture.
          </p>
        )}
        {proposer && !voteEnCours && (
          <form className="mb-4 space-y-3 rounded-lg border border-line bg-surface-2 p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await agir("proposer", "/votes/responsable", { utilisateurId: candidat }, "Le vote est ouvert. Les membres peuvent voter dès maintenant.")) {
                setProposer(false); setCandidat("");
              }
            }}>
            <div>
              <label htmlFor="candidat" className="label">Candidat au poste de responsable</label>
              <select id="candidat" className="input" value={candidat} onChange={(e) => setCandidat(e.target.value)} required>
                <option value="">Choisir un membre</option>
                {candidats.map((m) => <option key={m.utilisateurId} value={m.utilisateurId}>{m.nom}</option>)}
              </select>
            </div>
            <p className="text-[12.5px] text-ink-2">
              Un vote s&apos;ouvre pour {g.regles.dureeVoteJours} jours : {actifs.length} membres actifs votent. Adopté à la {libelleModeVote(g.regles.modeVote)}
              {g.regles.modeVote === "MajoriteDesVotants" ? `, si au moins ${g.regles.quorumPourcent} % des membres votent.` : "."}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary" disabled={busy !== null || !candidat}>Ouvrir le vote</button>
              <button type="button" className="btn-ghost" onClick={() => setProposer(false)}>Annuler</button>
            </div>
          </form>
        )}
        {ouverts.length === 0 ? <p className="text-muted">Aucun vote en cours.</p> : (
          <ul className="space-y-4">
            {ouverts.map((v) => (
              <li key={v.id} className="space-y-2 rounded-lg border border-line p-3" data-testid="vote-ouvert">
                <p className="font-medium text-ink">{v.candidatNom} comme responsable</p>
                <p className="text-[12.5px] text-muted">Proposé par {v.proposeParNom} · clôture le {dateSure(v.fermeLe)}</p>
                <p className="text-[12.5px] text-muted">
                  {v.pour + v.contre} votants sur {v.electeurs} · adopté à la {libelleModeVote(v.mode)}
                  {v.mode === "MajoriteDesVotants" ? ` (quorum ${v.quorumPourcent} %)` : ""}
                </p>
                <div className="space-y-1 text-[13px]">
                  <div className="flex justify-between"><span className="text-ink-2">Pour</span><span className="font-semibold text-good num">{v.pour}</span></div>
                  <Barre valeur={v.pour} total={v.electeurs} couleur="bg-good" />
                  <div className="flex justify-between"><span className="text-ink-2">Contre</span><span className="font-semibold text-bad num">{v.contre}</span></div>
                  <Barre valeur={v.contre} total={v.electeurs} couleur="bg-bad" />
                </div>
                {v.monVote !== null && <Badge status="info" label={v.monVote ? "Vous avez voté pour" : "Vous avez voté contre"} />}
                {v.peutVoter ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" className="btn-danger btn-sm" disabled={busy !== null} onClick={() => voter(v, false)}>
                      {v.monVote === false && <Icon name="check" className="h-3.5 w-3.5" />}Contre</button>
                    <button type="button" className="btn-primary btn-sm" disabled={busy !== null} onClick={() => voter(v, true)}>
                      {v.monVote === true && <Icon name="check" className="h-3.5 w-3.5" />}Pour</button>
                  </div>
                ) : <p className="text-[12.5px] text-muted">Seuls les membres actifs à l&apos;ouverture du vote votent.</p>}
                {v.peutVoter && v.monVote !== null && <p className="text-[12.5px] text-muted">Vous pouvez changer votre vote tant qu&apos;il est ouvert.</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={`Votes terminés (${clos.length})`}>
        {clos.length === 0 ? <p className="text-muted">Aucun vote terminé.</p> : (
          <ul className="divide-y divide-line">
            {clos.map((v) => (
              <li key={v.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">{v.candidatNom} comme responsable</span>
                  <Badge status={v.statut === "Adopte" ? "valide" : "rejete"} label={v.statut === "Adopte" ? "Adopté" : "Rejeté"} />
                </div>
                <p className="text-[12.5px] text-muted">{v.pour} pour · {v.contre} contre · {v.electeurs} électeurs · clos le {v.closLe ? jourSur(v.closLe) : "—"}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Règles de vote">
        <p className="text-ink-2">
          Un vote dure {g.regles.dureeVoteJours} jours. Il est adopté à la {libelleModeVote(g.regles.modeVote)}
          {g.regles.modeVote === "MajoriteDesVotants" ? `, si au moins ${g.regles.quorumPourcent} % des membres actifs ont voté` : ""}.
          Il se clôt plus tôt dès que le résultat ne peut plus changer.
        </p>
      </Card>
    </div>
  );
}

/** Today as "2026-11-14" (local date), the default date of a séance report. */
function aujourdhuiIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "2026-11-14" when it is a real calendar date, else null (same check as the mobile form). */
export function dateSeanceValide(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(a, mo - 1, j));
  return d.getUTCDate() === j && d.getUTCMonth() === mo - 1 ? d.toISOString().slice(0, 10) : null;
}

/**
 * Any member writes a séance report (same fields as the mobile app): date, title, place, who attended, agenda,
 * minutes and the decisions taken. Published once, it cannot be edited.
 */
export function FormulaireSeance({ base, g, setG, onFini }: {
  base: string; g: Gouvernance; setG: (g: Gouvernance) => void; onFini: (m: Message) => void;
}) {
  const [date, setDate] = useState(aujourdhuiIso);
  const [titre, setTitre] = useState("");
  const [lieu, setLieu] = useState("");
  const [presents, setPresents] = useState<string[]>([]);
  const [ordre, setOrdre] = useState("");
  const [compteRendu, setCompteRendu] = useState("");
  const [decisions, setDecisions] = useState<string[]>([""]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const tous = g.membres.map((m) => m.nom);
  const basculer = (nom: string) => setPresents((p) => (p.includes(nom) ? p.filter((x) => x !== nom) : [...p, nom]));

  async function publier(e: FormEvent) {
    e.preventDefault();
    const iso = dateSeanceValide(date);
    if (!iso) { setMessage({ ok: false, text: "Date invalide : choisissez la date de la séance." }); return; }
    if (!titre.trim() || !compteRendu.trim()) { setMessage({ ok: false, text: "Rapport incomplet : le titre et le compte rendu sont obligatoires." }); return; }
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(`${base}/seances`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: iso, titre: titre.trim(), lieu: lieu.trim() || undefined, presents, ordreDuJour: ordre.trim() || undefined,
          compteRendu: compteRendu.trim(), decisions: decisions.map((d) => d.trim()).filter(Boolean),
        }),
      });
      if (!res.ok) { setMessage({ ok: false, text: await erreurDeReponse(res, "Publication impossible.") }); return; }
      const data = (await res.json().catch(() => null)) as Gouvernance | null;
      if (data?.seances) setG(data);
      onFini({ ok: true, text: "Rapport publié : tous les membres peuvent le lire. Il est inscrit dans l'historique." });
    } catch {
      setMessage({ ok: false, text: SERVEUR_INJOIGNABLE });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={publier} className="mb-4 space-y-3 rounded-lg border border-line bg-surface-2 p-3" data-testid="form-seance">
      <AvisMessage message={message} testId="message-seance" />
      <div>
        <label htmlFor="seance-date" className="label">Date de la séance</label>
        <input id="seance-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      <div>
        <label htmlFor="seance-titre" className="label">Titre</label>
        <input id="seance-titre" className="input" value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={200}
          placeholder="Ex. Assemblée générale de novembre" required />
      </div>
      <div>
        <label htmlFor="seance-lieu" className="label">Lieu</label>
        <input id="seance-lieu" className="input" value={lieu} onChange={(e) => setLieu(e.target.value)} maxLength={200} placeholder="Facultatif" />
      </div>
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="label mb-0">Présents ({presents.length})</span>
          {tous.length > 0 && (
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPresents(presents.length === tous.length ? [] : tous)}>
              {presents.length === tous.length ? "Aucun" : "Tout le monde"}</button>
          )}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Présents">
          {tous.map((n, i) => (
            <button key={`${n}-${i}`} type="button" aria-pressed={presents.includes(n)} onClick={() => basculer(n)}
              className={`rounded-lg h-9 px-3 text-[13px] font-medium border transition-colors ${
                presents.includes(n) ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface text-ink-2 hover:bg-surface-2"}`}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label htmlFor="seance-ordre" className="label">Ordre du jour</label>
        <textarea id="seance-ordre" className="input min-h-[70px] py-2" value={ordre} onChange={(e) => setOrdre(e.target.value)} placeholder="Facultatif" />
      </div>
      <div>
        <label htmlFor="seance-compte-rendu" className="label">Compte rendu</label>
        <textarea id="seance-compte-rendu" className="input min-h-[140px] py-2" value={compteRendu} onChange={(e) => setCompteRendu(e.target.value)}
          placeholder="Ce qui a été dit, présenté, discuté…" required />
      </div>
      <div className="space-y-2">
        <span className="label">Décisions prises</span>
        {decisions.map((d, i) => (
          <div key={i} className="flex items-center gap-2">
            <label htmlFor={`seance-decision-${i}`} className="sr-only">Décision {i + 1}</label>
            <input id={`seance-decision-${i}`} className="input flex-1 min-w-0" value={d} placeholder={`Décision ${i + 1}`}
              onChange={(e) => setDecisions((l) => l.map((x, j) => (j === i ? e.target.value : x)))} />
            {decisions.length > 1 && (
              <button type="button" className="btn-ghost btn-sm text-bad" aria-label={`Retirer la décision ${i + 1}`}
                onClick={() => setDecisions((l) => l.filter((_, j) => j !== i))}>Retirer</button>
            )}
          </div>
        ))}
        <button type="button" className="btn-ghost btn-sm" onClick={() => setDecisions((l) => [...l, ""])}>+ Ajouter une décision</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Publication…" : "Publier le rapport"}</button>
        <button type="button" className="btn-ghost" onClick={() => onFini(null)} disabled={busy}>Annuler</button>
      </div>
      <p className="text-[12.5px] text-muted">Un rapport publié ne peut plus être modifié : relisez-le avant.</p>
    </form>
  );
}

export function Seances({ base, g, setG }: { base: string; g: Gouvernance; setG: (g: Gouvernance) => void }) {
  const [q, setQ] = useState("");
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [rediger, setRediger] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const liste = useMemo(() => {
    const t = sansAccents(q.trim());
    return g.seances.filter((x) => !t || sansAccents([x.titre, x.lieu ?? "", x.ordreDuJour ?? "", x.compteRendu, ...x.decisions, ...x.presents].join(" ")).includes(t));
  }, [g, q]);

  return (
    <Card title="Rapports de séance" subtitle={`${g.seances.length} rapport(s) · chaque rapport est inscrit dans l'historique et ne peut pas être modifié.`}
      actions={rediger ? undefined : (
        <button type="button" className="btn-secondary btn-sm" data-testid="rediger-seance" onClick={() => { setRediger(true); setMessage(null); }}>
          <Icon name="plus" className="h-3.5 w-3.5" />Rédiger un rapport</button>
      )}>
      <AvisMessage message={message} testId="message-seances" />
      {rediger && <FormulaireSeance base={base} g={g} setG={setG} onFini={(m) => { setRediger(false); setMessage(m); }} />}
      <label htmlFor="recherche-seance" className="sr-only">Rechercher un rapport</label>
      <input id="recherche-seance" className="input mb-4" placeholder="Rechercher (décision, sujet, participant…)" value={q} onChange={(e) => setQ(e.target.value)} />
      {liste.length === 0 ? (
        <EmptyState icon="list" title={q ? "Aucun rapport ne correspond." : "Aucun rapport de séance pour le moment."} />
      ) : (
        <ul className="space-y-3">
          {liste.map((x) => {
            const deplie = ouverte === x.id;
            return (
              <li key={x.id} className="rounded-lg border border-line p-3 space-y-2">
                <p className="text-[12.5px] text-muted">{jourSur(x.date)}{x.lieu ? ` · ${x.lieu}` : ""}</p>
                <p className="font-medium text-ink break-words">{x.titre}</p>
                {x.decisions.length > 0 && (
                  <div>
                    <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Décisions</p>
                    <ul className="list-disc pl-5 text-ink">{x.decisions.map((d, i) => <li key={i} className="break-words">{d}</li>)}</ul>
                  </div>
                )}
                {deplie && (
                  <div className="space-y-2 text-ink">
                    {x.ordreDuJour && <div><p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Ordre du jour</p><p className="whitespace-pre-line break-words">{x.ordreDuJour}</p></div>}
                    <div><p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Compte rendu</p><p className="whitespace-pre-line break-words">{x.compteRendu}</p></div>
                    <div><p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Présents ({x.presents.length})</p><p className="break-words">{x.presents.join(", ") || "—"}</p></div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] text-muted">Rédigé par {x.auteurNom}</span>
                  <button type="button" className="btn-ghost btn-sm" aria-expanded={deplie} onClick={() => setOuverte(deplie ? null : x.id)}>
                    {deplie ? "Réduire" : "Lire le compte rendu"}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function Chronologie({ base, participantId, titre = "Historique" }: { base: string; participantId?: string; titre?: string }) {
  const [categorie, setCategorie] = useState("");
  const [saisie, setSaisie] = useState("");
  const [recherche, setRecherche] = useState("");
  const [donnees, setDonnees] = useState<Evenement[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    const qs = new URLSearchParams();
    if (categorie) qs.set("categorie", categorie);
    if (participantId) qs.set("participantId", participantId);
    if (recherche) qs.set("q", recherche);
    setDonnees(null);
    fetch(`${base}/chronologie${qs.toString() ? `?${qs.toString()}` : ""}`)
      .then(async (res) => {
        if (!vivant) return;
        if (!res.ok) { setErreur(await erreurDeReponse(res, "L'historique n'a pas pu être chargé.")); return; }
        const d = await res.json();
        if (!vivant) return;
        if (Array.isArray(d)) { setDonnees(d); setErreur(null); } else setErreur("L'historique n'a pas pu être chargé.");
      })
      .catch(() => { if (vivant) setErreur(SERVEUR_INJOIGNABLE); });
    return () => { vivant = false; };
  }, [base, categorie, participantId, recherche]);

  const [affiches, setAffiches] = useState(PAGE_HISTORIQUE);
  useEffect(() => { setAffiches(PAGE_HISTORIQUE); }, [base, categorie, participantId, recherche]);
  const visibles = useMemo(() => (donnees ?? []).slice(0, affiches), [donnees, affiches]);
  const sections = useMemo(() => grouperParMois(visibles), [visibles]);
  const libelle = Object.fromEntries(CATEGORIES.map((c) => [c.cle, c.label]));

  return (
    <Card title={titre} subtitle="Journal infalsifiable : chaque ligne est chaînée à la précédente.">
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setRecherche(saisie.trim()); }}>
        <label htmlFor="recherche-historique" className="sr-only">Rechercher dans l&apos;historique</label>
        <input id="recherche-historique" className="input" placeholder="Rechercher (ex. médicaments, palier…)" value={saisie}
          onChange={(e) => setSaisie(e.target.value)} onBlur={() => setRecherche(saisie.trim())} />
        <button type="submit" className="btn-secondary h-10">Chercher</button>
      </form>
      <div className="mb-4">
        <Puces label="Catégorie" options={CATEGORIES.map((c) => ({ valeur: c.cle, label: c.label }))} valeur={categorie} onChoix={setCategorie} />
      </div>
      <AvisErreur erreur={erreur} />
      {!erreur && donnees === null && <p className="text-muted">Chargement…</p>}
      {donnees && <p className="mb-3 text-[12.5px] text-muted">
        {donnees.length > visibles.length ? `Les ${visibles.length} plus récents sur ${donnees.length} événements` : `${donnees.length} événement(s)`}</p>}
      {donnees && donnees.length === 0 && <EmptyState icon="list" title="Rien ne correspond à cette recherche." />}
      <div className="space-y-4">
        {sections.map((s) => (
          <section key={s.mois}>
            <h3 className="mb-2 text-[13px] font-semibold text-ink">{s.mois}</h3>
            <ol className="divide-y divide-line rounded-lg border border-line">
              {s.items.map((e) => (
                <li key={`${e.source}-${e.sequence}`} className="px-3 py-2.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <time className="text-[12.5px] text-muted">{dateSure(e.horodatage)}</time>
                    <span className="rounded-full bg-surface-2 px-2 h-6 inline-flex items-center text-[12px] text-ink-2">{libelle[e.categorie] ?? e.categorie}</span>
                  </div>
                  <p className="text-ink break-words">{e.resume}</p>
                  {e.acteurNom && <p className="text-[12.5px] text-muted">par {e.acteurNom}</p>}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {donnees && donnees.length > visibles.length && (
        <VoirPlus reste={donnees.length - visibles.length} onClick={() => setAffiches((n) => n + PAGE_HISTORIQUE)} />
      )}
    </Card>
  );
}

/** Events shown at first, and added by each « Voir plus ». */
const PAGE_HISTORIQUE = 30;
