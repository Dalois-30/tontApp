"use client";

import { useRouter } from "next/navigation";

export default function DeconnexionLien() {
  const router = useRouter();
  async function deconnexion() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }
  return (
    <button type="button" onClick={deconnexion} className="btn-ghost btn-sm">
      Se déconnecter
    </button>
  );
}
