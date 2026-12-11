"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { destinationApresConnexion, erreurFormulaire } from "@/lib/motDePasse";

/**
 * Current password, new one and its confirmation. On success the session is renewed by the route; when
 * <c>force</c> (provisional password), the user then goes to their space, otherwise a confirmation shows.
 */
export default function ChangerMotDePasseForm({ force = false }: { force?: boolean }) {
  const router = useRouter();
  const [ancien, setAncien] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState("");
  const [succes, setSucces] = useState("");
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur("");
    setSucces("");
    const locale = erreurFormulaire({ ancien, nouveau, confirmation });
    if (locale) { setErreur(locale); return; }
    setEnvoi(true);
    try {
      const res = await fetch("/api/profil/mot-de-passe", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ancien, nouveau }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErreur(data.error ?? "Le mot de passe n'a pas pu être changé."); return; }
      if (data.reconnexion) { router.push("/login"); router.refresh(); return; }
      setAncien(""); setNouveau(""); setConfirmation("");
      if (force) { router.push(destinationApresConnexion({ espace: data.espace, role: data.role })); router.refresh(); return; }
      setSucces("Votre mot de passe a été changé.");
    } catch {
      setErreur("Le serveur ne répond pas. Réessayez dans un instant.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={envoyer} noValidate>
      {erreur && <div className="notice-err" role="alert">{erreur}</div>}
      {succes && <div className="notice-ok" role="status">{succes}</div>}
      <div>
        <label htmlFor="ancien" className="label">{force ? "Mot de passe provisoire" : "Mot de passe actuel"}</label>
        <input id="ancien" type="password" autoComplete="current-password" required value={ancien}
          onChange={(e) => setAncien(e.target.value)} className="input" />
      </div>
      <div>
        <label htmlFor="nouveau" className="label">Nouveau mot de passe</label>
        <input id="nouveau" type="password" autoComplete="new-password" required value={nouveau}
          onChange={(e) => setNouveau(e.target.value)} className="input" aria-describedby="regles-mdp" />
        <p id="regles-mdp" className="mt-1.5 text-[12px] text-muted">
          Au moins 8 caractères, avec une majuscule, une minuscule et un chiffre.
        </p>
      </div>
      <div>
        <label htmlFor="confirmation" className="label">Confirmer le nouveau mot de passe</label>
        <input id="confirmation" type="password" autoComplete="new-password" required value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)} className="input" />
      </div>
      <button type="submit" disabled={envoi} className="btn-primary w-full h-10">
        {envoi ? "Enregistrement…" : force ? "Choisir ce mot de passe" : "Changer mon mot de passe"}
      </button>
    </form>
  );
}
