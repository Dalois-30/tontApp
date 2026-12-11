import { Suspense } from "react";
import Sidebar, { RolePlateformeProvider } from "@/components/Sidebar";
import { UtilisateurProvider } from "@/components/membre/commun";
import { siegeDeLEspace } from "@/lib/espace";
import { getEspace, getSession } from "@/lib/session";

export const metadata = { title: "Mon espace membre" };

/** The member's space: every account, whatever its platform role, follows here the groups it takes part in. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const bureau = siegeDeLEspace(await getEspace());
  return (
    <RolePlateformeProvider role={session.role}>
      <UtilisateurProvider id={session.id}>
        <div className="lg:flex min-h-screen">
          <Suspense fallback={null}>
            <Sidebar role={session.role} nom={session.nom} siegeBureau={bureau} />
          </Suspense>
          <main className="flex-1 min-w-0 px-4 md:px-8 py-6 md:py-8">
            <div className="mx-auto max-w-4xl space-y-6">{children}</div>
          </main>
        </div>
      </UtilisateurProvider>
    </RolePlateformeProvider>
  );
}
