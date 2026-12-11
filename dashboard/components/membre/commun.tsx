"use client";

/**
 * Small shared pieces of the member's space: session context, back link, messages, tabs, choice chips,
 * instalment strip, key-value line, the payment declaration block and the "Voir plus" button.
 */
import Link from "next/link";
import { createContext, useContext, type FormEvent, type ReactNode } from "react";
import { Card, Icon } from "@/components/ui";
import { formatMontantDevise, jourSur, libelleDevise, MOYENS } from "@/lib/membre";
import type { EcheanceProjet } from "@/lib/types";

const DeviseDuGroupe = createContext<string | null | undefined>(undefined);

/** The group's currency (from the API) for the amounts of the page. */
export function DeviseProvider({ devise, children }: { devise?: string | null; children: ReactNode }) {
  return <DeviseDuGroupe.Provider value={devise}>{children}</DeviseDuGroupe.Provider>;
}

/** Formats an amount in the group's currency (XAF shown as FCFA). */
export function useMontant(): (montant: number) => string {
  const devise = useContext(DeviseDuGroupe);
  return (montant: number) => formatMontantDevise(montant, devise);
}

/** Outcome of an action, shown above the section (green or red). */
export type Message = { ok: boolean; text: string } | null;

/** The one sentence shown when a call does not reach the server. */
export const SERVEUR_INJOIGNABLE = "Le serveur ne répond pas. Réessayez dans un instant.";

export function RetourGroupes() {
  return <Link href="/membre" className="inline-flex items-center gap-1 hover:text-ink"><Icon name="back" className="h-3.5 w-3.5" />Mes groupes</Link>;
}

/** Outcome of an action. */
export function AvisMessage({ message, testId = "message" }: { message: Message; testId?: string }) {
  if (!message) return null;
  return <div role="status" data-testid={testId} className={message.ok ? "notice-ok" : "notice-err"}>{message.text}</div>;
}

/** A section that could not be (re)loaded: the data shown may be stale. */
export function AvisErreur({ erreur, testId }: { erreur: string | null; testId?: string }) {
  if (!erreur) return null;
  return <div role="alert" data-testid={testId} className="notice-err">{erreur}</div>;
}

/** "Voir plus" under a list that has more to show. */
export function VoirPlus({ onClick, busy = false, reste }: { onClick: () => void; busy?: boolean; reste?: number }) {
  return (
    <button type="button" className="btn-ghost btn-sm mt-3" onClick={onClick} disabled={busy} data-testid="voir-plus">
      {busy ? "Chargement…" : `Voir plus${reste !== undefined && reste > 0 ? ` (${reste} restant${reste > 1 ? "s" : ""})` : ""}`}
    </button>
  );
}

/**
 * The member's payment declaration (project or tontine): a notice instead of the form when the group or the
 * member's status forbids it, a sentence when nothing is due, else amount, method and reference. `children`
 * comes first in the form (the tontine's round choice).
 */
export function DeclarationPaiement({
  titre, sousTitre, blocage, rien, devise, montant, onMontant, indication, moyen, onMoyen, reference, onReference,
  busy, onSubmit, bouton, children,
}: {
  titre: string; sousTitre: string; blocage: string | null; rien?: ReactNode; devise?: string | null;
  montant: string; onMontant: (v: string) => void; indication?: ReactNode;
  moyen: string; onMoyen: (v: string) => void; reference: string; onReference: (v: string) => void;
  busy: boolean; onSubmit: (e: FormEvent) => void; bouton: string; children?: ReactNode;
}) {
  return (
    <Card title={titre} subtitle={blocage ? undefined : sousTitre}>
      {blocage ? <p className="notice-info" data-testid="declaration-bloquee">{blocage}</p>
        : rien ? rien : (
          <form onSubmit={onSubmit} className="space-y-4" data-testid="form-declaration">
            {children}
            <div>
              <label htmlFor="montant" className="label">Montant versé ({libelleDevise(devise)})</label>
              <input id="montant" inputMode="numeric" className="input num" value={montant} required maxLength={20}
                onChange={(e) => onMontant(e.target.value.replace(/[^\d\s]/g, ""))} />
              {indication && <p className="hint">{indication}</p>}
            </div>
            <div>
              <span className="label">Moyen de paiement</span>
              <Puces label="Moyen de paiement" options={MOYENS.map((m) => ({ valeur: m, label: m }))} valeur={moyen} onChoix={onMoyen} />
            </div>
            <div>
              <label htmlFor="reference" className="label">Référence (n° de transaction, de reçu…)</label>
              <input id="reference" className="input" value={reference} onChange={(e) => onReference(e.target.value)} placeholder="Facultatif" maxLength={120} />
            </div>
            <button type="submit" className="btn-primary h-10 w-full sm:w-auto" disabled={busy}><Icon name="send" />{bouton}</button>
          </form>
        )}
    </Card>
  );
}

const UtilisateurCourant = createContext("");

export function UtilisateurProvider({ id, children }: { id: string; children: ReactNode }) {
  return <UtilisateurCourant.Provider value={id}>{children}</UtilisateurCourant.Provider>;
}

/** Id of the signed-in account (display only: the API decides what is theirs). */
export const useUtilisateurId = () => useContext(UtilisateurCourant);

/** Tabs that wrap on a narrow screen (never a horizontal scroll). */
export function Onglets<T extends string>({ onglets, actif, onChoix, label }: {
  onglets: { cle: T; label: string; compteur?: number }[]; actif: T; onChoix: (cle: T) => void; label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {onglets.map((o) => (
        <button key={o.cle} role="tab" type="button" aria-selected={actif === o.cle} data-testid={`onglet-${o.cle}`}
          onClick={() => onChoix(o.cle)}
          className={`inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-[13px] font-medium border transition-colors ${
            actif === o.cle ? "bg-brand text-on-brand border-brand" : "bg-surface text-ink-2 border-line hover:bg-surface-2 hover:text-ink"}`}>
          {o.label}
          {o.compteur !== undefined && o.compteur > 0 && (
            <span className={`rounded-full px-1.5 text-[11px] ${actif === o.cle ? "bg-on-brand/20" : "bg-surface-2"}`}>{o.compteur}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Single choice among a few values (payment method, tier, filter), as pressable chips. */
export function Puces<T extends string | number>({ options, valeur, onChoix, label, desactive = false }: {
  options: { valeur: T; label: string }[]; valeur: T | null; onChoix: (v: T) => void; label: string; desactive?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={String(o.valeur)} type="button" role="radio" aria-checked={valeur === o.valeur} disabled={desactive}
          onClick={() => onChoix(o.valeur)}
          className={`rounded-lg h-9 px-3 text-[13px] font-medium border transition-colors disabled:opacity-45 ${
            valeur === o.valeur ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface text-ink-2 hover:bg-surface-2"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const CASE: Record<string, string> = { soldee: "bg-good", partielle: "bg-warn-mark", en_retard: "bg-bad", a_venir: "bg-surface-2 ring-1 ring-inset ring-line" };
export const CASE_LIBELLE: Record<string, string> = { soldee: "soldée", partielle: "partielle", en_retard: "en retard", a_venir: "à venir" };

/** One cell per instalment, coloured by status; wraps instead of overflowing. */
export function BandeEcheances({ echeances, avenir = false }: { echeances: EcheanceProjet[]; avenir?: boolean }) {
  const fm = useMontant();
  const liste = avenir ? echeances : echeances.filter((e) => e.statut !== "a_venir");
  const soldees = liste.filter((e) => e.statut === "soldee").length;
  return (
    <div className="flex flex-wrap gap-[3px]" role="img" aria-label={`${soldees} échéances soldées sur ${liste.length}`}>
      {liste.map((e) => (
        <span key={e.numero} title={`Échéance ${e.numero} · ${jourSur(e.date)} · ${fm(e.paye)} / ${fm(e.palier)} (${CASE_LIBELLE[e.statut]})`}
          className={`h-3.5 w-2.5 rounded-[2px] ${CASE[e.statut]}`} />
      ))}
    </div>
  );
}

/** Legend of the strip: « à venir » only when the strip shows the upcoming instalments. */
export function LegendeEcheances({ avenir = false }: { avenir?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2" data-testid="legende-echeances">
      {Object.entries(CASE_LIBELLE).filter(([k]) => avenir || k !== "a_venir").map(([k, l]) => (
        <li key={k} className="inline-flex items-center gap-1.5"><span className={`h-3 w-2.5 rounded-[2px] ${CASE[k]}`} />{l}</li>
      ))}
    </ul>
  );
}

/** "Label ........ value" line that wraps on a narrow screen. */
export function Ligne({ label, children, ton }: { label: ReactNode; children: ReactNode; ton?: "bad" | "info" | "good" }) {
  const couleur = ton === "bad" ? "text-bad font-medium" : ton === "info" ? "text-info" : ton === "good" ? "text-good" : "text-ink";
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
      <dt className="text-ink-2">{label}</dt>
      <dd className={`num text-right ${couleur}`}>{children}</dd>
    </div>
  );
}
