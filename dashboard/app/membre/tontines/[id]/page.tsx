"use client";

/**
 * A tontine seen by a member (same journey as the mobile app): the current round, my situation, my payment to
 * declare, my payments, every member's status, every payment, the bureau and its votes, the séance reports and
 * the history. Validating, adhesions and reminders stay in the bureau's space.
 */
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, EmptyState, Meter, PageHeader } from "@/components/ui";
import {
  AvisErreur, AvisMessage, DeclarationPaiement, DeviseProvider, Ligne, Onglets, Puces, RetourGroupes, SERVEUR_INJOIGNABLE,
  useMontant, useUtilisateurId, VoirPlus, type Message,
} from "@/components/membre/commun";
import { BureauEtVotes, Chronologie, Seances, useGouvernance } from "@/components/membre/Gouvernance";
import { libellePeriodicite, libelleStatutGroupe, libelleStatutMembre } from "@/lib/format";
import {
  blocageDeclarationTontine, dateSure, erreurDeReponse, jourSur, lireMontant, monMembre, MOYENS, statutVersementMoi,
  tourOuvert, toursDus, trierParRang,
} from "@/lib/membre";
import type { MembreDto, PaginatedResult, TontineDto, VersementDto, VersementMoi } from "@/lib/types";

type Onglet = "situation" | "membres" | "versements" | "bureau" | "seances" | "historique";

/** Reads a section's answer: its JSON, or the French error to show in that section only. */
async function lireSection<T>(r: PromiseSettledResult<Response>, defaut: string): Promise<{ data: T } | { erreur: string }> {
  if (r.status === "rejected") return { erreur: SERVEUR_INJOIGNABLE };
  if (!r.value.ok) return { erreur: await erreurDeReponse(r.value, defaut) };
  try { return { data: (await r.value.json()) as T }; } catch { return { erreur: defaut }; }
}

export default function TontineMembrePage({ params }: { params: Promise<{ id: string }> }) {
  const [t, setT] = useState<TontineDto | null>(null);
  return (
    <DeviseProvider devise={t?.devise}>
      <TontineMembre params={params} t={t} setT={setT} />
    </DeviseProvider>
  );
}

function TontineMembre({ params, t, setT }: {
  params: Promise<{ id: string }>; t: TontineDto | null; setT: (t: TontineDto) => void;
}) {
  const { id } = use(params);
  const base = `/api/membre/tontines/${id}`;
  const utilisateurId = useUtilisateurId();
  const fm = useMontant();
  const [erreur, setErreur] = useState<string | null>(null);
  const [mesVersements, setMesVersements] = useState<VersementMoi[] | null>(null);
  const [erreurMesVersements, setErreurMesVersements] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet>("situation");
  const gouv = useGouvernance(base);

  // Each section loads on its own: a failing "my payments" call does not blank the tontine, and the reverse.
  const charger = useCallback(async () => {
    const [details, mes] = await Promise.allSettled([fetch(`${base}/details`), fetch(`/api/membre/versements?tontineId=${id}`)]);
    const d = await lireSection<TontineDto>(details, "La tontine n'a pas pu être chargée.");
    if ("data" in d) { setT(d.data); setErreur(null); } else setErreur(d.erreur);
    const m = await lireSection<VersementMoi[]>(mes, "Vos versements n'ont pas pu être chargés.");
    if ("data" in m && Array.isArray(m.data)) { setMesVersements(m.data); setErreurMesVersements(null); }
    else setErreurMesVersements("erreur" in m ? m.erreur : "Vos versements n'ont pas pu être chargés.");
  }, [base, id, setT]);
  useEffect(() => { void charger(); }, [charger]);

  if (!t) {
    return erreur
      ? <><RetourGroupes /><div className="notice-err" role="alert">{erreur}</div></>
      : <p className="text-muted">Chargement de la tontine…</p>;
  }

  const tour = tourOuvert(t);
  const moi = monMembre(t, utilisateurId);
  const membres = t.membres.filter((m) => m.statut !== "adhesion_en_attente");
  const tresorier = gouv.g?.bureau.tresorierNom ?? "le trésorier";

  return (
    <>
      <PageHeader eyebrow={<RetourGroupes />} title={t.nom}
        badge={<Badge status={t.status} label={libelleStatutGroupe(t.status)} />}
        subtitle={t.description || undefined}>
        <p className="text-[13px] text-muted">
          Cotisation {fm(t.montantCotisation)} · {libellePeriodicite(t.periodicite).toLowerCase()} · {membres.length} membres
          {gouv.g ? ` · responsable ${gouv.g.bureau.responsableNom} · trésorier ${gouv.g.bureau.tresorierNom}` : ""}
        </p>
      </PageHeader>

      {/* A reload that failed after an action: what is shown may be out of date. */}
      <AvisErreur erreur={erreur && `${erreur} Les informations affichées peuvent ne pas être à jour.`} testId="erreur-rechargement" />

      {tour ? (
        <div className="card p-5 space-y-3" data-testid="tour-actuel">
          <p className="text-[13px] text-ink-2">Tour en cours</p>
          <p className="text-[22px] leading-tight font-semibold text-ink">Tour n°{tour.numero}{tour.beneficiaire ? ` · ${tour.beneficiaire.nom}` : ""}</p>
          <div className="flex flex-wrap justify-between gap-x-3 text-[13px] text-ink-2">
            <span>{tour.nombrePayes ?? 0} / {tour.nombreAttendus ?? 0} cotisations couvertes</span>
            {tour.montantAttendu ? <span className="num">{fm(tour.montantCollecte ?? 0)} sur {fm(tour.montantAttendu)}</span> : null}
          </div>
          <Meter value={tour.nombreAttendus ? ((tour.nombrePayes ?? 0) / tour.nombreAttendus) * 100 : 0} label="Cotisations couvertes sur ce tour" />
          {tour.dateLimite && <p className="text-[13px] text-muted">Fin du tour le {jourSur(tour.dateLimite)}</p>}
        </div>
      ) : (
        <div className="card p-5"><p className="text-ink-2">
          {t.status === "Draft" ? "La tontine n'a pas encore démarré : le premier tour s'ouvrira à son activation." : "Aucun tour ouvert pour le moment."}
        </p></div>
      )}

      <Onglets label="Sections de la tontine" actif={onglet} onChoix={setOnglet} onglets={[
        { cle: "situation", label: "Ma situation" },
        { cle: "membres", label: "Membres" },
        { cle: "versements", label: "Tous les versements" },
        { cle: "bureau", label: "Bureau et votes", compteur: gouv.g?.votes.filter((v) => v.statut === "Ouvert").length },
        { cle: "seances", label: "Séances" },
        { cle: "historique", label: "Historique" },
      ]} />

      {onglet === "situation" && (moi
        ? <MaSituation t={t} moi={moi} tresorier={tresorier} mesVersements={mesVersements}
            erreurMesVersements={erreurMesVersements} recharger={charger} />
        : <div className="card"><EmptyState icon="user" title="Vous n'êtes pas membre de cette tontine">
            Vous la suivez sans y cotiser. Les autres onglets montrent la situation de tous les membres.
          </EmptyState></div>)}
      {onglet === "membres" && <Membres t={t} membres={membres} moi={moi} />}
      {onglet === "versements" && <TousLesVersements base={base} />}
      {(onglet === "bureau" || onglet === "seances") && !gouv.g && (
        gouv.erreur ? <div className="notice-err" role="alert">{gouv.erreur}</div> : <p className="text-muted">Chargement…</p>)}
      {onglet === "bureau" && gouv.g && <BureauEtVotes base={base} g={gouv.g} setG={gouv.setG} />}
      {onglet === "seances" && gouv.g && <Seances base={base} g={gouv.g} setG={gouv.setG} />}
      {onglet === "historique" && <Chronologie base={base} titre="Historique de la tontine" />}
    </>
  );
}

function MaSituation({ t, moi, tresorier, mesVersements, erreurMesVersements, recharger }: {
  t: TontineDto; moi: MembreDto; tresorier: string; mesVersements: VersementMoi[] | null; erreurMesVersements: string | null;
  recharger: () => Promise<void>;
}) {
  const fm = useMontant();
  const blocage = blocageDeclarationTontine(t.status, moi.statut);
  const dus = useMemo(() => toursDus(t, moi), [t, moi]);
  const [tourChoisi, setTourChoisi] = useState<string | null>(null);
  const tourId = tourChoisi !== null && dus.some((x) => x.id === tourChoisi) ? tourChoisi : dus[0]?.id ?? null;
  const du = dus.find((x) => x.id === tourId);
  const [saisie, setSaisie] = useState<{ cle: string; valeur: string } | null>(null);
  const montant = saisie && saisie.cle === tourId ? saisie.valeur : du ? String(du.reste) : String(t.montantCotisation);
  const [moyen, setMoyen] = useState<string>(MOYENS[0]);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const numeros = new Map(t.tours.map((x) => [x.id, x.numero]));
  const statutTour = libelleStatutMembre(moi);

  async function declarer(e: React.FormEvent) {
    e.preventDefault();
    if (blocage) { setMessage({ ok: false, text: blocage }); return; }
    if (!du) { setMessage({ ok: false, text: "Aucune cotisation due pour le moment." }); return; }
    const valeur = lireMontant(montant);
    if (valeur === null) { setMessage({ ok: false, text: "Saisissez le montant versé : un nombre entier positif." }); return; }
    setBusy(true); setMessage(null);
    try {
      const res = await fetch("/api/versements/manuel", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tontineId: t.id, tourId: du.id, montant: valeur, moyen, reference: reference.trim() || undefined }),
      });
      if (!res.ok) { setMessage({ ok: false, text: await erreurDeReponse(res, "La déclaration n'a pas pu être enregistrée.") }); return; }
      setSaisie(null); setReference(""); setTourChoisi(null);
      setMessage({ ok: true, text: `Versement de ${fm(valeur)} déclaré pour le tour ${du.numero} : il est en attente de validation par ${tresorier}. Il comptera comme payé dès sa validation.` });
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

      <Card title="Ma situation">
        <dl className="divide-y divide-line">
          <Ligne label="Tour en cours">
            <Badge status={moi.statut} label={statutTour} />
          </Ligne>
          <Ligne label="Reste dû (tours passés)" ton={(moi.resteDu ?? 0) > 0 ? "bad" : undefined}>
            {fm(moi.resteDu ?? 0)}{(moi.toursImpayes ?? []).length > 0 ? ` (tours ${moi.toursImpayes!.join(", ")})` : ""}
          </Ligne>
          {(moi.avance ?? 0) > 0 && <Ligne label="Avance (prochains tours)">{fm(moi.avance ?? 0)}</Ligne>}
          {(moi.enAttenteTotal ?? 0) > 0 && <Ligne label="En attente de validation" ton="info">{fm(moi.enAttenteTotal ?? 0)}</Ligne>}
          {moi.rang ? <Ligne label="Mon rang de bénéficiaire">{moi.rang}</Ligne> : null}
        </dl>
      </Card>

      <DeclarationPaiement titre="Déclarer ma cotisation" blocage={blocage} devise={t.devise}
        sousTitre={`Remettez la cotisation à ${tresorier} ou payez par mobile money, puis déclarez-la ici. Le trésorier vérifie et valide.`}
        rien={dus.length === 0
          ? <p className="text-ink-2" data-testid="rien-a-declarer">Aucune cotisation due : tout est payé ou en attente de validation.</p>
          : undefined}
        montant={montant} onMontant={(v) => setSaisie({ cle: tourId ?? "", valeur: v })}
        moyen={moyen} onMoyen={setMoyen} reference={reference} onReference={setReference}
        busy={busy} onSubmit={declarer} bouton="Déclarer le versement">
        <div>
          <span className="label">Tour payé</span>
          <Puces label="Tour payé" valeur={tourId} onChoix={(x) => setTourChoisi(x)} options={dus.map((x) => ({
            valeur: x.id,
            label: `Tour ${x.numero}${x.enCours ? " (en cours)" : " (en retard)"}${x.reste < t.montantCotisation ? ` · reste ${fm(x.reste)}` : ""}`,
          }))} />
        </div>
      </DeclarationPaiement>

      <Card title={`Mes versements${mesVersements ? ` (${mesVersements.length})` : ""}`}>
        <AvisErreur erreur={erreurMesVersements} testId="erreur-mes-versements" />
        {mesVersements === null ? (erreurMesVersements ? null : <p className="text-muted">Chargement…</p>)
          : mesVersements.length === 0 ? <p className="text-muted">Aucun versement pour le moment.</p> : (
          <ul className="divide-y divide-line" data-testid="mes-versements">
            {[...mesVersements].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((v) => {
              const statut = statutVersementMoi(v.statut);
              return (
                <li key={v.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink num">{fm(v.montant)}</span>
                    <Badge status={statut} label={statut === "en_attente" ? "En attente de validation" : undefined} />
                  </div>
                  <p className="text-[12.5px] text-muted">
                    {numeros.has(v.tourId) ? `Tour ${numeros.get(v.tourId)} · ` : ""}{dateSure(v.createdAt)}
                    {v.confirmedAt ? ` · validé le ${jourSur(v.confirmedAt)}` : ""}{v.referenceExterne ? ` · réf. ${v.referenceExterne}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Membres({ t, membres, moi }: { t: TontineDto; membres: MembreDto[]; moi?: MembreDto }) {
  const fm = useMontant();
  const tries = trierParRang(membres);
  return (
    <Card title={`Membres (${membres.length})`} subtitle="Le statut de chacun sur le tour en cours, visible de tous les membres.">
      <ul className="divide-y divide-line" data-testid="liste-membres">
        {tries.map((m) => (
          <li key={m.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-ink break-words min-w-0">
                {m.rang ? <span className="text-muted num">{m.rang}. </span> : null}{m.nom}{m.id === moi?.id ? " (moi)" : ""}
              </span>
              <Badge status={m.statut} label={libelleStatutMembre(m)} />
            </div>
            {(m.resteDu ?? 0) > 0 && (
              <p className="text-[12.5px] text-bad">Reste dû : {fm(m.resteDu ?? 0)} (tours {(m.toursImpayes ?? []).join(", ")})</p>
            )}
            {(m.avance ?? 0) > 0 && <p className="text-[12.5px] text-muted">Avance : {fm(m.avance ?? 0)} (couvrira les prochains tours)</p>}
          </li>
        ))}
      </ul>
      {t.tours.length > 0 && <p className="mt-3 text-[12.5px] text-muted">{t.tours.length} tour(s) ouvert(s) depuis le début.</p>}
    </Card>
  );
}

type LigneVersement = VersementDto & { preuve?: string | null; motif?: string | null };

/** Every payment of the tontine, newest first, 50 at a time (« Voir plus » asks the next page). */
function TousLesVersements({ base }: { base: string }) {
  const fm = useMontant();
  const [items, setItems] = useState<LigneVersement[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    setBusy(true);
    fetch(`${base}/versements?page=${page}&pageSize=${TAILLE_PAGE}`)
      .then(async (res) => {
        if (!vivant) return;
        if (!res.ok) { setErreur(await erreurDeReponse(res, "Les versements n'ont pas pu être chargés.")); return; }
        const d = (await res.json()) as PaginatedResult<LigneVersement>;
        if (!vivant) return;
        setItems((avant) => {
          const deja = new Set((page === 1 ? [] : avant ?? []).map((v) => v.id));
          return [...(page === 1 ? [] : avant ?? []), ...d.items.filter((v) => !deja.has(v.id))];
        });
        setTotal(d.totalCount);
        setErreur(null);
      })
      .catch(() => { if (vivant) setErreur(SERVEUR_INJOIGNABLE); })
      .finally(() => { if (vivant) setBusy(false); });
    return () => { vivant = false; };
  }, [base, page]);

  return (
    <Card title={`Tous les versements${items ? ` (${total})` : ""}`} subtitle="Déclarés, validés et rejetés : tout est visible de tous les membres.">
      <AvisErreur erreur={erreur} />
      {!erreur && !items && <p className="text-muted">Chargement…</p>}
      {items && items.length === 0 && <p className="text-muted">Aucun versement pour le moment.</p>}
      {items && items.length > 0 && (
        <>
          <ul className="divide-y divide-line" data-testid="tous-versements">
            {items.map((v) => (
              <li key={v.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink break-words min-w-0">{v.payeurNom} · <span className="num">{fm(v.montant)}</span></span>
                  <Badge status={v.status} label={v.status === "en_attente" ? "En attente de validation" : undefined} />
                </div>
                <p className="text-[12.5px] text-muted break-words">
                  {v.tourNumero ? `Tour ${v.tourNumero} · ` : ""}{dateSure(v.dateCreation)}{v.preuve ? ` · ${v.preuve}` : ""}
                </p>
                {v.status === "rejete" && v.motif && <p className="text-[12.5px] text-bad break-words">Motif : {v.motif}</p>}
              </li>
            ))}
          </ul>
          {total > items.length && <VoirPlus busy={busy} reste={total - items.length} onClick={() => setPage((x) => x + 1)} />}
        </>
      )}
    </Card>
  );
}

const TAILLE_PAGE = 50;
