import Link from "next/link";
import { formatJour, formatMontant, libelleStatutGroupe } from "@/lib/format";
import type { ProjetAdminItem } from "@/lib/types";
import { Badge, EmptyState } from "@/components/ui";

const pourcent = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** Every collective project of the platform (admin): no personal data, the name opens the existing detail page. */
export function TableauProjets({ projets, loading }: { projets: ProjetAdminItem[]; loading: boolean }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Nom</th><th>Statut</th><th className="text-right">Participants</th><th className="text-right">Objectif</th>
          <th className="text-right">Collecté</th><th className="text-right">Progression</th><th>Début</th><th>Créé le</th>
        </tr>
      </thead>
      <tbody>
        {loading ? <tr><td colSpan={8} className="text-center text-muted py-8">Chargement…</td></tr>
          : projets.length === 0 ? <tr><td colSpan={8}><EmptyState icon="target" title="Aucun projet trouvé" /></td></tr>
          : projets.map((p) => (
            <tr key={p.id}>
              <td className="font-medium text-ink">
                <Link href={`/gestionnaire/projets/${p.id}`} className="hover:text-brand hover:underline">{p.nom}</Link>
              </td>
              <td><Badge status={p.statut} label={libelleStatutGroupe(p.statut)} /></td>
              <td className="text-right num">{p.participantsCount}</td>
              <td className="text-right num whitespace-nowrap">{formatMontant(p.objectif)}</td>
              <td className="text-right num whitespace-nowrap">{formatMontant(p.totalCollecte)}</td>
              <td className="text-right num whitespace-nowrap">{pourcent.format(p.progression)} %</td>
              <td className="text-ink-2 whitespace-nowrap">{formatJour(p.dateDebut)}</td>
              <td className="text-ink-2 whitespace-nowrap">{formatJour(p.createdAt)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}
