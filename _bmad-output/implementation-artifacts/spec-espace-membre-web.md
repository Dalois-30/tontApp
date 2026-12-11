---
title: 'Espace membre sur le web (sans installation)'
type: 'feature'
created: '2026-12-11'
status: 'in-progress'
baseline_commit: '5fbf495d3a6952ff9afae7a0b5e6f96632892c4a'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Sur le web, un membre ordinaire n'a rien : la connexion mène à `/gestionnaire`, pensé pour le bureau, et la page d'accueil ne parle que de l'« Espace gestionnaire ». Les membres de l'association qui n'installent pas l'APK doivent pouvoir suivre et déclarer leurs cotisations depuis le navigateur de leur téléphone.

**Approach:** Un espace `/membre` (responsive, d'abord pensé pour le téléphone) qui reprend le parcours membre de l'app mobile, en s'appuyant sur les mêmes endpoints API et sur les proxys Next existants. Après connexion, un membre qui ne siège dans aucun bureau arrive sur `/membre` ; un membre du bureau arrive sur `/gestionnaire` et peut basculer vers `/membre` ; l'Admin sur `/admin`.

**Décision (porteur, 2026-12-11) :** APK et espace web, les deux. Un même compte (même téléphone) peut être Admin de la plateforme et membre d'un groupe : les deux accès coexistent, sans second compte.

## Boundaries & Constraints

**Always:** Parité de comportement avec le mobile pour un membre (source : écrans `mobile/src/screens/app/projet/*`, `groupe/*`, `TontineDetailScreen`, `HistoriqueVersementsScreen`, `ProfilScreen`) : mes projets et tontines ; pour un projet, ma situation (palier, échéances, payé/partiel/dû, report de trop-perçu), la situation de tous les membres (transparence), déclarer un paiement, demander un changement de palier, bureau / votes / séances / chronologie ; pour une tontine, tour actuel et mes versements ; profil (changement de mot de passe de la spec A). Toutes les règles restent côté API : le web n'en recalcule aucune. Même charte que le dashboard actuel (`components/ui.tsx`). Textes en français. Page d'accueil : le bouton devient « Se connecter ».

**Never:** Pas d'actions du bureau dans `/membre` (validation, dépenses, nomination) : elles restent dans `/gestionnaire`. Pas de nouvel endpoint API si un endpoint existant suffit. Pas d'appel direct du navigateur à l'API (toujours via les routes Next et le cookie httpOnly).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Connexion membre simple | membre sans siège au bureau | arrive sur `/membre` | N/A |
| Connexion bureau | responsable/trésorier | `/gestionnaire`, lien « Mon espace membre » | N/A |
| Admin aussi membre | compte Admin lié à un participant (porteur, M019) | `/admin` avec lien « Mon espace membre » ; `/membre` montre sa participation comme pour tout membre | N/A |
| Déclaration | montant + moyen + date | paiement « en attente de validation » visible tout de suite | refus API → message français |
| Écran 360 px | téléphone | tout lisible sans défilement horizontal | N/A |
| Sans projet ni tontine | nouveau compte | état vide explicatif | N/A |

</frozen-after-approval>

## Code Map

- `dashboard/app/login/page.tsx` (l.31 redirection selon rôle), `dashboard/app/api/auth/login/route.ts` -- choisir `/membre` ou `/gestionnaire` (appartenance au bureau : `GET /api/v1/{type}/{id}/gouvernance` ou la route `api/bureau/tontines` existante).
- `dashboard/middleware.ts` -- `/membre` : tout compte authentifié.
- `dashboard/app/api/projets/[[...path]]/route.ts` -- proxy générique déjà utilisable pour projets et gouvernance des projets ; ajouter les proxys manquants (tontines du membre, `membres/moi/versements`, gouvernance des tontines) sur le même modèle sûr (segments validés).
- `dashboard/app/gestionnaire/projets/[id]/page.tsx`, `components/StatusBadge.tsx`, `components/ui.tsx`, `lib/format.ts` -- composants à réutiliser.
- `mobile/src/screens/app/projet/statuts.ts`, `mobile/src/types/api.ts` -- libellés et types de référence.
- `dashboard/components/Sidebar.tsx` -- navigation membre (mobile : menu repliable).
- `dashboard/app/page.tsx` -- bouton d'accueil.

## Tasks & Acceptance

**Execution:**
- [ ] `dashboard/app/membre/page.tsx` -- mes projets et tontines.
- [ ] `dashboard/app/membre/projets/[id]/page.tsx` (+ composants) -- situation, membres, déclaration, palier, bureau/votes/séances/chronologie.
- [ ] `dashboard/app/membre/tontines/[id]/page.tsx` -- tour actuel, mes versements.
- [ ] proxys Next manquants, redirection après login, middleware, Sidebar, accueil.
- [ ] Tests vitest des composants et de la redirection ; vérification Playwright à 360 px.

**Acceptance Criteria:**
- Given un membre créé par l'Admin, when il se connecte sur le web depuis un téléphone, change son mot de passe et déclare un paiement, then le trésorier le voit à valider dans `/gestionnaire/paiements`.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands:**
- `make test-front` (vérifier `free -m`) -- expected: vert.
- `cd dashboard && npx tsc --noEmit && npm run lint` -- expected: propre.

**Manual checks (if no CLI):**
- Captures Playwright 360×800 de `/membre` et d'un projet : lisibles, sans débordement.
