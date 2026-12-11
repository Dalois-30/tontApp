"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge, EmptyState, Icon, Meter, PageHeader } from "@/components/ui";
import { formatMontant, libellePeriodicite, libelleStatutGroupe } from "@/lib/format";
import { erreurDeReponse } from "@/lib/membre";
import type { ProjetResume, TontineResume } from "@/lib/types";

type Etat<T> = T[] | { erreur: string } | null;

async function charger<T>(url: string, defaut: string): Promise<Etat<T>> {
  try {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as T[]) : { erreur: await erreurDeReponse(res, defaut) };
  } catch {
    return { erreur: "Le serveur ne répond pas. Réessayez dans un instant." };
  }
}

/** Home of the member's space: the collective projects and the tontines of the account. */
export default function MesGroupes() {
  const [projets, setProjets] = useState<Etat<ProjetResume>>(null);
  const [tontines, setTontines] = useState<Etat<TontineResume>>(null);

  useEffect(() => {
    void charger<ProjetResume>("/api/projets", "Vos projets n'ont pas pu être chargés.").then(setProjets);
    void charger<TontineResume>("/api/membre/tontines/mes-tontines", "Vos tontines n'ont pas pu être chargées.").then(setTontines);
  }, []);

  const vide = Array.isArray(projets) && Array.isArray(tontines) && projets.length === 0 && tontines.length === 0;

  return (
    <>
      <PageHeader eyebrow="Mon espace" title="Mes groupes"
        subtitle="Vos projets collectifs et vos tontines : votre situation, celle de tous les membres, vos paiements à déclarer." />

      {vide && (
        <div className="card" data-testid="etat-vide">
          <EmptyState icon="users" title="Vous ne participez encore à aucun groupe">
            Quand le responsable d&apos;un projet ou d&apos;une tontine vous inscrit, le groupe apparaît ici. Vous pourrez alors suivre
            vos échéances et déclarer vos paiements depuis ce téléphone.
          </EmptyState>
        </div>
      )}

      {!vide && (
        <>
          <section className="space-y-3" aria-labelledby="titre-projets">
            <h2 id="titre-projets" className="section-title">Projets collectifs</h2>
            {projets === null && <p className="text-muted">Chargement…</p>}
            {projets && !Array.isArray(projets) && <div className="notice-err" role="alert">{projets.erreur}</div>}
            {Array.isArray(projets) && projets.length === 0 && <p className="text-muted">Aucun projet collectif.</p>}
            {Array.isArray(projets) && projets.length > 0 && (
              <ul className="grid gap-3 md:grid-cols-2">
                {projets.map((p) => (
                  <li key={p.id}>
                    <Link href={`/membre/projets/${p.id}`} data-testid="carte-projet"
                      className="card p-4 flex flex-col gap-3 hover:border-brand/50 transition-colors">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <span className="font-semibold text-ink break-words min-w-0">{p.nom}</span>
                        <Badge status={p.statut} label={libelleStatutGroupe(p.statut)} />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap justify-between gap-x-3 text-[12.5px] text-ink-2">
                          <span>{formatMontant(p.totalCollecte)} sur {formatMontant(p.objectif)}</span>
                          <span className="num">{p.progression} %</span>
                        </div>
                        <Meter value={p.progression} label={`Progression de ${p.nom}`} />
                      </div>
                      {p.monPalier !== null ? (
                        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                          <div><dt className="inline text-muted">Mon palier </dt><dd className="inline num text-ink">{formatMontant(p.monPalier)}</dd></div>
                          <div><dt className="inline text-muted">Reste dû </dt>
                            <dd className={`inline num ${(p.monResteDu ?? 0) > 0 ? "text-bad font-medium" : "text-good"}`}>
                              {(p.monResteDu ?? 0) > 0 ? formatMontant(p.monResteDu ?? 0) : "à jour"}</dd></div>
                        </dl>
                      ) : <p className="text-[12.5px] text-muted">Vous suivez ce projet sans y être inscrit comme participant.</p>}
                      <span className="inline-flex items-center gap-1 text-[13px] font-medium text-brand">Ouvrir <Icon name="arrow" className="h-3.5 w-3.5" /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3" aria-labelledby="titre-tontines">
            <h2 id="titre-tontines" className="section-title">Tontines</h2>
            {tontines === null && <p className="text-muted">Chargement…</p>}
            {tontines && !Array.isArray(tontines) && <div className="notice-err" role="alert">{tontines.erreur}</div>}
            {Array.isArray(tontines) && tontines.length === 0 && <p className="text-muted">Aucune tontine.</p>}
            {Array.isArray(tontines) && tontines.length > 0 && (
              <ul className="grid gap-3 md:grid-cols-2">
                {tontines.map((t) => (
                  <li key={t.id}>
                    <Link href={`/membre/tontines/${t.id}`} data-testid="carte-tontine"
                      className="card p-4 flex flex-col gap-3 hover:border-brand/50 transition-colors">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <span className="font-semibold text-ink break-words min-w-0">{t.name}</span>
                        <Badge status={t.status} label={libelleStatutGroupe(t.status)} />
                      </div>
                      <p className="text-[13px] text-ink-2">
                        Cotisation {formatMontant(t.contributionAmount)} · {libellePeriodicite(t.periodicity).toLowerCase()} · {t.currentMemberCount} membres
                      </p>
                      <span className="inline-flex items-center gap-1 text-[13px] font-medium text-brand">Ouvrir <Icon name="arrow" className="h-3.5 w-3.5" /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
