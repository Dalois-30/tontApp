import { redirect } from "next/navigation";
import { Logo } from "@/components/Sidebar";
import ChangerMotDePasseForm from "@/components/ChangerMotDePasseForm";
import DeconnexionLien from "./DeconnexionLien";
import { getSession } from "@/lib/session";

export const metadata = { title: "Choisir mon mot de passe" };

/** First login with a provisional password: the only page open until the user has chosen their own. */
export default async function MotDePasseForcePage() {
  const session = await getSession();
  if (!session.doitChangerMotDePasse) redirect("/profil");
  return (
    <div className="min-h-screen flex flex-col justify-center px-6 md:px-16 py-12">
      <div className="w-full max-w-sm mx-auto space-y-8">
        <Logo />
        <div className="space-y-1.5">
          <h1 className="text-[26px] font-semibold text-ink">Choisissez votre mot de passe</h1>
          <p className="text-ink-2">
            {session.nom ? `Bienvenue ${session.nom}. ` : ""}Votre compte a été créé avec un mot de passe provisoire :
            remplacez-le par un mot de passe que vous seul connaissez pour continuer.
          </p>
        </div>
        <ChangerMotDePasseForm force />
        <DeconnexionLien />
      </div>
    </div>
  );
}
