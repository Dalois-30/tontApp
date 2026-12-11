"use client";

import { useEffect, useState } from "react";
import type { ProjetAdminItem } from "@/lib/types";
import { Card, PageHeader } from "@/components/ui";
import Pagination from "@/components/Pagination";
import { TableauProjets } from "@/components/admin/TableauProjets";

/** Where the admin list stands: loading, failed, or a page of projects. */
export type EtatProjets =
  | { statut: "chargement" }
  | { statut: "erreur" }
  | { statut: "ok"; items: ProjetAdminItem[]; total: number; totalPages: number };

/** Loads one page of every project; never throws (a failure becomes the « erreur » state). */
export async function chargerProjets(page: number): Promise<EtatProjets> {
  try {
    const res = await fetch(`/api/admin/projets?page=${page}&pageSize=20`);
    if (!res.ok) return { statut: "erreur" };
    const d = await res.json();
    return { statut: "ok", items: d.items ?? [], total: d.totalCount ?? 0, totalPages: d.totalPages ?? 1 };
  } catch {
    return { statut: "erreur" };
  }
}

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Search by name, case and accent insensitive (« lumiere » finds « Lumière »). */
export function filtrerProjets(items: ProjetAdminItem[], q: string): ProjetAdminItem[] {
  const cherche = sansAccents(q.trim());
  return cherche ? items.filter((p) => sansAccents(p.nom).includes(cherche)) : items;
}

/** The list as displayed for a given state (no effect: rendered as is by the tests). */
export function VueProjetsAdmin({ etat, q, onQ, page, onPage }: {
  etat: EtatProjets; q: string; onQ: (q: string) => void; page: number; onPage: (p: number) => void;
}) {
  const sousTitre = etat.statut === "ok" ? `${etat.total} projet(s) sur la plateforme.`
    : "Tous les projets de cotisation de la plateforme.";
  return (
    <>
      <PageHeader eyebrow="Plateforme" title="Projets" subtitle={sousTitre} />
      <Card bodyClassName="" title="Tous les projets de cotisation"
        actions={<input aria-label="Rechercher un projet" placeholder="Rechercher par nom" value={q} onChange={(e) => onQ(e.target.value)} className="input h-9 w-56" />}>
        {etat.statut === "erreur"
          ? <div className="notice-err m-5 md:m-6">Impossible de charger les projets. Vérifiez votre connexion puis rechargez la page.</div>
          : (
            <>
              <div className="overflow-x-auto mt-4 border-t border-line">
                <TableauProjets projets={etat.statut === "ok" ? filtrerProjets(etat.items, q) : []} loading={etat.statut === "chargement"} />
              </div>
              {etat.statut === "ok" && (
                <div className="px-5 md:px-6 border-t border-line"><Pagination page={page} totalPages={etat.totalPages} onPageChange={onPage} /></div>
              )}
            </>
          )}
      </Card>
    </>
  );
}

export default function ProjetsAdmin() {
  const [etat, setEtat] = useState<EtatProjets>({ statut: "chargement" });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");

  useEffect(() => {
    let actif = true;
    setEtat({ statut: "chargement" });
    chargerProjets(page).then((e) => { if (actif) setEtat(e); });
    return () => { actif = false; };
  }, [page]);

  return <VueProjetsAdmin etat={etat} q={q} onQ={setQ} page={page} onPage={setPage} />;
}
