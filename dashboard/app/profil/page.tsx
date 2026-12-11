import { Suspense } from "react";
import { redirect } from "next/navigation";
import Sidebar, { RolePlateformeProvider } from "@/components/Sidebar";
import ChangerMotDePasseForm from "@/components/ChangerMotDePasseForm";
import { Card, PageHeader } from "@/components/ui";
import { CHEMIN_CHANGEMENT } from "@/lib/motDePasse";
import { getEspace, getSession } from "@/lib/session";
import { navigationDuProfil } from "@/lib/espace";

export const metadata = { title: "Mon profil" };

export default async function ProfilPage() {
  const session = await getSession();
  if (session.doitChangerMotDePasse) redirect(CHEMIN_CHANGEMENT);
  // The profile belongs to no space: show the account's own (administration, bureau's or member's).
  const nav = navigationDuProfil(session.role, await getEspace());
  return (
    <RolePlateformeProvider role={session.role}>
      <div className="lg:flex min-h-screen">
        <Suspense fallback={null}>
          <Sidebar role={session.role} nom={session.nom} siegeBureau={nav.siegeBureau} espace={nav.espace} />
        </Suspense>
        <main className="flex-1 min-w-0 px-4 md:px-8 py-6 md:py-8">
          <div className="mx-auto max-w-2xl space-y-6">
            <PageHeader eyebrow="Compte" title="Mon profil" />
            <Card title="Mes informations">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[14px]">
                <dt className="text-muted">Nom</dt><dd className="text-ink">{session.nom || "—"}</dd>
                <dt className="text-muted">Téléphone</dt><dd className="text-ink num">{session.telephone || "—"}</dd>
                <dt className="text-muted">Rôle</dt>
                <dd className="text-ink">{session.role === "Admin" ? "Administrateur" : session.role === "Gestionnaire" ? "Gestionnaire" : "Membre"}</dd>
              </dl>
            </Card>
            <Card title="Changer mon mot de passe" subtitle="Vous resterez connecté sur cet appareil.">
              <div className="max-w-sm"><ChangerMotDePasseForm /></div>
            </Card>
          </div>
        </main>
      </div>
    </RolePlateformeProvider>
  );
}
