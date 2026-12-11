"use client";

/**
 * A collective project seen by a member (same journey as the mobile app): my situation, my payment to
 * declare, my tier, every member's standing, every payment and expense, the bureau and its votes, the
 * séance reports and the history. Validating, expenses and naming stay in the bureau's space.
 */
import { use, useCallback, useEffect, useState } from "react";
import { Badge, Card, EmptyState, Meter, PageHeader } from "@/components/ui";
import {
  AvisErreur, AvisMessage, BandeEcheances, CASE_LIBELLE, DeclarationPaiement, DeviseProvider, LegendeEcheances, Ligne,
  Onglets, Puces, RetourGroupes, SERVEUR_INJOIGNABLE, useMontant, type Message,
} from "@/components/membre/commun";
import { BureauEtVotes, Chronologie, Seances, useGouvernance } from "@/components/membre/Gouvernance";
import { libellePeriodicite, libelleStatutGroupe } from "@/lib/format";
import {
  blocageDeclarationProjet, blocagePalierProjet, dateSure, erreurDeReponse, filtrerParticipants, jourSur, lireMontant,
  montantSuggere, MOYENS, moyenAffiche, paliersProposes, porteeChangementPalier, reglesPalier, STATUT_PARTICIPANT,
  type FiltreMembres,
} from "@/lib/membre";
import type { ParticipantProjet, ProjetDetails } from "@/lib/types";

type Onglet = "situation" | "membres" | "paiements" | "bureau" | "seances" | "historique";

export default function ProjetMembrePage({ params }: { params: Promise<{ id: string }> }) {
  const [p, setP] = useState<ProjetDetails | null>(null);
  return (
    <DeviseProvider devise={p?.devise}>
      <ProjetMembre params={params} p={p} setP={setP} />
    </DeviseProvider>
  );
}

function ProjetMembre({ params, p, setP }: {
  params: Promise<{ id: string }>; p: ProjetDetails | null; setP: (p: ProjetDetails) => void;
}) {
  const { id } = use(params);
  const fm = useMontant();
  const base = `/api/projets/${id}`;
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet>("situation");
  const [historiqueDe, setHistoriqueDe] = useState<ParticipantProjet | null>(null);
  const gouv = useGouvernance(base);

  const charger = useCallback(async () => {
    try {
      const res = await fetch(base);
      if (res.ok) { setP(await res.json()); setErreur(null); }
      else setErreur(await erreurDeReponse(res, "Projet introuvable."));
    } catch {
      setErreur(SERVEUR_INJOIGNABLE);
    }
  }, [base, setP]);
  useEffect(() => { void charger(); }, [charger]);

  if (!p) {
    return erreur
      ? <><RetourGroupes /><div className="notice-err" role="alert">{erreur}</div></>
      : <p className="text-muted">Chargement du projet…</p>;
  }

  const moi = p.participants.find((x) => x.id === p.monParticipantId);
  const tresorier = p.bureau?.tresorierNom ?? "le trésorier";
  const enRetard = p.participants.filter((x) => x.resteDuExigible > 0).length;

  return (
    <>
      <PageHeader eyebrow={<RetourGroupes />} title={p.nom}
        badge={<Badge status={p.statut} label={libelleStatutGroupe(p.statut)} />}
        subtitle={p.description ?? undefined}>
        <p className="text-[13px] text-muted">
          Paliers {p.paliers.map((x) => fm(x)).join(" · ")} · {p.nombreEcheances} échéances {libellePeriodicite(p.periodicite).toLowerCase()}s · à partir du {jourSur(p.dateDebut)}
        </p>
      </PageHeader>

      {/* A reload that failed after an action: what is shown may be out of date. */}
      <AvisErreur erreur={erreur && `${erreur} Les informations affichées peuvent ne pas être à jour.`} testId="erreur-rechargement" />

      <div className="card p-5 space-y-3">
        <p className="text-[13px] text-ink-2">Collecté sur l&apos;objectif</p>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <p className="text-[30px] leading-none font-semibold tracking-tight text-ink num">{fm(p.totalCollecte)}</p>
          <p className="text-[18px] font-semibold text-brand num">{p.progression} %</p>
        </div>
        <p className="text-[13px] text-muted">sur {fm(p.objectif)}</p>
        <Meter value={p.progression} label="Progression vers l'objectif" />
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          <div><dt className="inline text-muted">Dépensé </dt><dd className="inline num text-ink">{fm(p.totalDepense)}</dd></div>
          <div><dt className="inline text-muted">Solde </dt><dd className="inline num text-ink">{fm(p.solde)}</dd></div>
          {p.bureau && <div><dt className="inline text-muted">Responsable </dt><dd className="inline text-ink">{p.bureau.responsableNom}</dd></div>}
          {p.bureau && <div><dt className="inline text-muted">Trésorier </dt><dd className="inline text-ink">{p.bureau.tresorierNom}</dd></div>}
        </dl>
        {p.journalValide === false && <p className="text-[13px] text-bad">Attention : le journal du projet semble altéré.</p>}
      </div>

      <Onglets label="Sections du projet" actif={onglet} onChoix={(o) => { setOnglet(o); if (o !== "historique") setHistoriqueDe(null); }} onglets={[
        { cle: "situation", label: "Ma situation" },
        { cle: "membres", label: "Membres", compteur: enRetard },
        { cle: "paiements", label: "Paiements et dépenses" },
        { cle: "bureau", label: "Bureau et votes", compteur: gouv.g?.votes.filter((v) => v.statut === "Ouvert").length },
        { cle: "seances", label: "Séances" },
        { cle: "historique", label: "Historique" },
      ]} />

      {onglet === "situation" && (moi
        ? <MaSituation p={p} moi={moi} tresorier={tresorier} setP={setP} recharger={charger} />
        : <div className="card"><EmptyState icon="user" title="Vous n'êtes pas inscrit comme participant">
            Vous suivez ce projet sans engagement à votre nom. Les autres onglets montrent la situation de tous les membres.
          </EmptyState></div>)}
      {onglet === "membres" && <Membres p={p} onHistorique={(x) => { setHistoriqueDe(x); setOnglet("historique"); }} />}
      {onglet === "paiements" && <PaiementsEtDepenses p={p} />}
      {(onglet === "bureau" || onglet === "seances") && !gouv.g && (
        gouv.erreur ? <div className="notice-err" role="alert">{gouv.erreur}</div> : <p className="text-muted">Chargement…</p>)}
      {onglet === "bureau" && gouv.g && <BureauEtVotes base={base} g={gouv.g} setG={gouv.setG} />}
      {onglet === "seances" && gouv.g && <Seances base={base} g={gouv.g} setG={gouv.setG} />}
      {onglet === "historique" && (
        <div className="space-y-3">
          {historiqueDe && (
            <div className="notice-info flex flex-wrap items-center justify-between gap-2">
              <span>Historique de {historiqueDe.nom}</span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setHistoriqueDe(null)}>Tout le projet</button>
            </div>
          )}
          <Chronologie base={base} participantId={historiqueDe?.id} key={historiqueDe?.id ?? "tout"} />
        </div>
      )}
    </>
  );
}

function MaSituation({ p, moi, tresorier, setP, recharger }: {
  p: ProjetDetails; moi: ParticipantProjet; tresorier: string; setP: (p: ProjetDetails) => void; recharger: () => Promise<void>;
}) {
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [saisie, setSaisie] = useState<string | null>(null);
  const [moyen, setMoyen] = useState<string>(MOYENS[0]);
  const [reference, setReference] = useState("");
  const [palierVise, setPalierVise] = useState<number | null>(null);
  const [toutes, setToutes] = useState(false);
  const fm = useMontant();

  const montant = saisie ?? montantSuggere(moi);
  const mesPaiements = p.paiements.filter((x) => x.participantId === moi.id)
    .sort((a, b) => Number(b.statut === "en_attente") - Number(a.statut === "en_attente") || b.saisiLe.localeCompare(a.saisiLe));
  const mesEnAttente = mesPaiements.filter((x) => x.statut === "en_attente");
  const echeances = moi.echeances ?? [];
  const echues = echeances.filter((e) => e.statut !== "a_venir");
  const visibles = toutes ? echeances : echues.slice(-12).reverse();
  const blocage = blocageDeclarationProjet(p.statut, moi.statut);
  const blocagePalier = blocagePalierProjet(p.statut, moi.statut);

  async function declarer(e: React.FormEvent) {
    e.preventDefault();
    if (blocage) { setMessage({ ok: false, text: blocage }); return; }
    const valeur = lireMontant(montant);
    if (valeur === null) { setMessage({ ok: false, text: "Saisissez le montant versé : un nombre entier positif." }); return; }
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(`/api/projets/${p.id}/paiements`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ montant: valeur, moyen, preuve: reference.trim() || undefined }),
      });
      if (!res.ok) { setMessage({ ok: false, text: await erreurDeReponse(res, "La déclaration n'a pas pu être enregistrée.") }); return; }
      setP(await res.json());
      setSaisie(null); setReference("");
      setMessage({ ok: true, text: `Paiement de ${fm(valeur)} déclaré : il est en attente de validation par ${tresorier}. Il comptera comme payé dès sa validation.` });
    } catch {
      setMessage({ ok: false, text: SERVEUR_INJOIGNABLE });
    } finally {
      setBusy(false);
    }
  }

  async function changerPalier() {
    if (palierVise === null) return;
    if (blocagePalier) { setMessage({ ok: false, text: blocagePalier }); return; }
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(`/api/projets/${p.id}/mon-palier`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ palier: palierVise }),
      });
      if (!res.ok) { setMessage({ ok: false, text: await erreurDeReponse(res, "Le changement de palier n'a pas pu être enregistré.") }); return; }
      const { statut } = await res.json().catch(() => ({ statut: "" }));
      setPalierVise(null);
      setMessage({ ok: true, text: statut === "applique"
        ? "Palier modifié : votre nouveau palier est pris en compte."
        : `Demande envoyée : elle attend la validation de ${tresorier}. Votre palier actuel reste dû en attendant.` });
      await recharger();
    } catch {
      setMessage({ ok: false, text: SERVEUR_INJOIGNABLE });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <AvisMessage message={message} />

      <Card title="Mon engagement">
        <dl className="divide-y divide-line">
          <Ligne label="Mon palier"><span className="font-semibold">{fm(moi.palierActuel)}</span> / échéance</Ligne>
          {moi.palierDemande !== null && <Ligne label="Demande en attente" ton="info">passage à {fm(moi.palierDemande)}</Ligne>}
          <Ligne label="Déjà payé (validé)">{fm(moi.totalPaye)}</Ligne>
          <Ligne label="Reste dû aujourd'hui" ton={moi.resteDuExigible > 0 ? "bad" : "good"}>
            {moi.resteDuExigible > 0 ? fm(moi.resteDuExigible) : "à jour"}</Ligne>
          <Ligne label="Avance (échéances futures)">{fm(moi.avance)}</Ligne>
          <Ligne label="Engagement total">{fm(moi.engagementTotal)}</Ligne>
        </dl>
        {mesEnAttente.length > 0 && (
          <p className="mt-3 text-[13px] font-medium text-info" data-testid="mes-en-attente">
            {mesEnAttente.length} paiement(s) déclaré(s) pour {fm(mesEnAttente.reduce((t, x) => t + x.montant, 0))}, en attente de validation par {tresorier}.
          </p>
        )}
        {echeances.length > 0 && (
          <div className="mt-4 space-y-2">
            <BandeEcheances echeances={echeances} />
            <LegendeEcheances />
            <p className="text-[12.5px] text-muted">
              {echues.filter((e) => e.statut === "soldee").length} échéances soldées sur {echues.length} échues. Un trop-perçu se reporte sur les échéances suivantes.
            </p>
          </div>
        )}
      </Card>

      <DeclarationPaiement titre="Déclarer un paiement" blocage={blocage} devise={p.devise}
        sousTitre={`Remettez l'argent à ${tresorier} ou payez par mobile money, puis déclarez-le ici. Le trésorier vérifie et valide.`}
        montant={montant} onMontant={setSaisie}
        indication={`Proposé : ${moi.resteDuExigible > 0 ? "votre reste dû aujourd'hui" : "une échéance à votre palier"}.`}
        moyen={moyen} onMoyen={setMoyen} reference={reference} onReference={setReference}
        busy={busy} onSubmit={declarer} bouton="Déclarer le paiement" />

      {blocagePalier ? (
        <Card title="Changer de palier"><p className="notice-info" data-testid="palier-bloque">{blocagePalier}</p></Card>
      ) : (
        <Card title="Changer de palier" subtitle={reglesPalier(p.regles)}>
          <Puces label="Nouveau palier" desactive={busy || moi.palierDemande !== null}
            options={paliersProposes(p.paliers, moi.palierActuel, p.regles).map((x) => ({ valeur: x, label: fm(x) }))}
            valeur={palierVise ?? moi.palierActuel}
            onChoix={(x) => setPalierVise(x === moi.palierActuel ? null : x)} />
          {moi.palierDemande !== null && <p className="hint">Une demande est déjà en attente de validation.</p>}
          {palierVise !== null && (
            <div className="mt-4 space-y-3 rounded-lg border border-line bg-surface-2 p-3" data-testid="confirmation-palier">
              <p className="text-ink">{porteeChangementPalier(p.regles, moi.palierActuel, palierVise, tresorier)}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary" disabled={busy} onClick={changerPalier}>
                  {palierVise < moi.palierActuel ? "Baisser mon palier" : "Augmenter mon palier"}</button>
                <button type="button" className="btn-ghost" onClick={() => setPalierVise(null)}>Annuler</button>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card title={toutes ? `Toutes mes échéances (${echeances.length})` : "Mes dernières échéances (payé / dû)"}
        actions={echeances.length > 0 ? <button type="button" className="btn-ghost btn-sm" onClick={() => setToutes((v) => !v)}>
          {toutes ? "Les 12 dernières" : "Tout l'échéancier"}</button> : undefined}>
        {visibles.length === 0 ? <p className="text-muted">Aucune échéance échue pour le moment.</p> : <ListeEcheances echeances={visibles} />}
      </Card>

      <Card title={`Mes paiements (${mesPaiements.length})`}>
        {mesPaiements.length === 0 ? <p className="text-muted">Aucun paiement enregistré.</p> : <ListePaiements paiements={mesPaiements} tresorier={tresorier} />}
      </Card>
    </div>
  );
}

function ListeEcheances({ echeances }: { echeances: NonNullable<ParticipantProjet["echeances"]> }) {
  const fm = useMontant();
  return (
    <ul className="divide-y divide-line">
      {echeances.map((e) => (
        <li key={e.numero} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0 text-[13px]">
          <span className="text-ink-2"><span className="text-muted num">n°{e.numero}</span> · {jourSur(e.date)}</span>
          <span className="flex items-center gap-2">
            <span className="num text-ink">{fm(e.paye)} / {fm(e.palier)}</span>
            <Badge status={e.statut} label={CASE_LIBELLE[e.statut].charAt(0).toUpperCase() + CASE_LIBELLE[e.statut].slice(1)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function ListePaiements({ paiements, tresorier, avecNom = false }: { paiements: ProjetDetails["paiements"]; tresorier: string; avecNom?: boolean }) {
  const fm = useMontant();
  return (
    <ul className="divide-y divide-line" data-testid="liste-paiements">
      {paiements.map((y) => (
        <li key={y.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-ink num">{avecNom ? `${y.participantNom} · ` : ""}{fm(y.montant)}</span>
            <Badge status={y.statut} label={y.statut === "en_attente" ? "En attente de validation" : undefined} />
          </div>
          <p className="text-[12.5px] text-muted break-words">
            {dateSure(y.saisiLe)} · {moyenAffiche(y.preuve)}{y.saisiParNom ? ` · déclaré par ${y.saisiParNom}` : ""}
            {y.statut === "valide" && y.decideParNom ? ` · validé par ${y.decideParNom}` : ""}
            {y.statut === "en_attente" ? ` · à valider par ${tresorier}` : ""}
          </p>
          {y.statut === "rejete" && y.motif && <p className="text-[12.5px] text-bad break-words">Motif : {y.motif}</p>}
        </li>
      ))}
    </ul>
  );
}

function Membres({ p, onHistorique }: { p: ProjetDetails; onHistorique: (x: ParticipantProjet) => void }) {
  const [q, setQ] = useState("");
  const [filtre, setFiltre] = useState<FiltreMembres>("tous");
  const [ouvert, setOuvert] = useState<string | null>(null);
  const fm = useMontant();
  const liste = filtrerParticipants(p.participants, q, filtre);
  const enRetard = p.participants.filter((x) => x.resteDuExigible > 0).length;
  const totalDu = p.participants.reduce((t, x) => t + x.resteDuExigible, 0);

  return (
    <Card title={`Membres et cotisations (${p.participants.length})`}
      subtitle={`${enRetard} avec un reste dû · ${fm(totalDu)} à recouvrer. La situation de chacun est visible de tous.`}>
      <div className="space-y-3 mb-4">
        <label htmlFor="recherche-membre" className="sr-only">Rechercher un membre</label>
        <input id="recherche-membre" className="input" placeholder="Rechercher un membre" value={q} onChange={(e) => setQ(e.target.value)} />
        <Puces<FiltreMembres> label="Filtrer les membres" valeur={filtre} onChoix={setFiltre} options={[
          { valeur: "tous", label: "Tous" },
          { valeur: "retard", label: `Reste dû (${enRetard})` },
          { valeur: "ajour", label: `À jour (${p.participants.length - enRetard})` },
        ]} />
        <LegendeEcheances />
      </div>
      {liste.length === 0 ? <p className="text-muted">Aucun membre ne correspond.</p> : (
        <ul className="space-y-2" data-testid="liste-membres">
          {liste.map((x) => {
            const deplie = ouvert === x.id;
            const paiements = p.paiements.filter((y) => y.participantId === x.id);
            return (
              <li key={x.id} className="rounded-lg border border-line">
                <button type="button" className="w-full text-left p-3 space-y-1.5" aria-expanded={deplie} onClick={() => setOuvert(deplie ? null : x.id)}>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink break-words min-w-0">{x.nom}{x.id === p.monParticipantId ? " (moi)" : ""}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {x.statut && x.statut !== "Actif" && <Badge status="suspendu" label={STATUT_PARTICIPANT[x.statut] ?? x.statut} />}
                      {x.resteDuExigible > 0 ? <Badge status="en_retard" label={`Doit ${fm(x.resteDuExigible)}`} /> : <Badge status="valide" label="À jour" />}
                    </span>
                  </span>
                  <span className="block text-[12.5px] text-ink-2">
                    Palier {fm(x.palierActuel)} · payé {fm(x.totalPaye)}
                    {x.avance > 0 ? ` · avance ${fm(x.avance)}` : ""}
                    {x.palierDemande !== null ? ` · demande ${fm(x.palierDemande)}` : ""}
                  </span>
                  {x.echeances && <BandeEcheances echeances={x.echeances} />}
                </button>
                {deplie && (
                  <div className="border-t border-line p-3 space-y-4">
                    <dl className="divide-y divide-line text-[13px]">
                      <Ligne label="Membre depuis le">{jourSur(x.dateAdhesion)}</Ligne>
                      <Ligne label="Engagement total">{fm(x.engagementTotal)}</Ligne>
                      <Ligne label="Reste dû aujourd'hui" ton={x.resteDuExigible > 0 ? "bad" : undefined}>{fm(x.resteDuExigible)}</Ligne>
                    </dl>
                    {(x.echeances ?? []).some((e) => e.statut !== "a_venir") && (
                      <div><p className="label">Échéances échues</p>
                        <ListeEcheances echeances={(x.echeances ?? []).filter((e) => e.statut !== "a_venir").slice(-12).reverse()} /></div>
                    )}
                    <div><p className="label">Paiements ({paiements.length})</p>
                      {paiements.length === 0 ? <p className="text-muted text-[13px]">Aucun paiement enregistré.</p>
                        : <ListePaiements paiements={paiements} tresorier={p.bureau?.tresorierNom ?? "le trésorier"} />}</div>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => onHistorique(x)}>Historique de ce membre</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function PaiementsEtDepenses({ p }: { p: ProjetDetails }) {
  const [tout, setTout] = useState(false);
  const fm = useMontant();
  const tries = [...p.paiements].sort((a, b) => Number(b.statut === "en_attente") - Number(a.statut === "en_attente") || b.saisiLe.localeCompare(a.saisiLe));
  const visibles = tout ? tries : tries.slice(0, 15);
  const tresorier = p.bureau?.tresorierNom ?? "le trésorier";
  return (
    <div className="space-y-4">
      <Card title={`Tous les paiements (${p.paiements.length})`} subtitle="Qui a déclaré, qui a validé : tout est visible de tous les membres.">
        {tries.length === 0 ? <p className="text-muted">Aucun paiement enregistré.</p> : <ListePaiements paiements={visibles} tresorier={tresorier} avecNom />}
        {tries.length > visibles.length && (
          <button type="button" className="btn-ghost btn-sm mt-3" onClick={() => setTout(true)}>Afficher les {tries.length} paiements</button>
        )}
      </Card>
      <Card title={`Dépenses (${p.depenses.length})`} subtitle={`Solde disponible : ${fm(p.solde)}.`}>
        {p.depenses.length === 0 ? <p className="text-muted">Aucune dépense.</p> : (
          <ul className="divide-y divide-line">
            {p.depenses.map((d) => (
              <li key={d.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink break-words min-w-0">{d.libelle}</span>
                  <span className="flex items-center gap-2"><span className="num text-ink">{fm(d.montant)}</span><Badge status={d.statut} /></span>
                </div>
                <p className="text-[12.5px] text-muted break-words">{jourSur(d.proposeeLe)} · {d.justificatif}</p>
                {d.statut === "rejete" && d.motif && <p className="text-[12.5px] text-bad break-words">Motif : {d.motif}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
