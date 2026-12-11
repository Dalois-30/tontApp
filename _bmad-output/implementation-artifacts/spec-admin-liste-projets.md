---
title: 'Administration : onglet Projets (liste de tous les projets de cotisation)'
type: 'feature'
created: '2026-12-11'
status: 'done'
baseline_commit: 'ecb107b6f3bc9d50a3672445df09cee88c614d0f'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** L'espace Administration (rôle Admin) ne connaît que les tontines : son menu n'a pas d'onglet Projets et /admin/tontines n'affiche que les tontines. Le projet de cotisation importé « Projet Jeunesse Lumière Santé et Vie » (production) est donc invisible pour le super admin dans son espace.

**Approach:** Ajouter un endpoint admin paginé listant tous les projets de la plateforme, une page /admin/projets (recherche, pagination, lien vers le détail existant), l'entrée « Projets » dans le menu admin et un compteur « Projets ouverts » dans la vue d'ensemble.

## Boundaries & Constraints

**Always:** endpoint réservé au rôle Admin (`[Authorize(Roles = "Admin")]`) ; tout texte visible en français ; réutiliser `PageResult<T>.From`, `pagingQuery`/`proxyToApi`, les composants `Card`/`Badge`/`EmptyState`/`PageHeader`/`Pagination` et `libelleStatutGroupe` ; le détail d'un projet s'ouvre sur la page existante `/gestionnaire/projets/{id}` (l'API accorde déjà `Droits.Admin`).

**Never:** pas de migration ni de changement de schéma ; pas de nouvelle page de détail admin ; ne pas modifier les droits de `ProjetService` ni la page /admin/tontines ; aucune donnée personnelle (téléphones des participants) dans la liste.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Liste | Admin, 1 projet ouvert (objectif 25 740 000, collecté 13 156 000, 20 participants) | ligne : nom, badge « Ouvert », 20, objectif, collecté, 51,1 %, date de début, créé le | N/A |
| Ordre | plusieurs projets | du plus récent (CreatedAt) au plus ancien | N/A |
| Objectif nul | Objectif = 0 | progression 0, pas de division par zéro | N/A |
| Aucun projet | base vide | « Aucun projet trouvé », « 0 projet(s) sur la plateforme » | N/A |
| Non admin | rôle Gestionnaire ou Membre | 403 de l'API ; le middleware renvoie déjà hors de /admin | refus |
| Pagination | page < 1, pageSize hors bornes | bornage existant de `PageResult.From` | N/A |

</frozen-after-approval>

## Code Map

- `src/Application/Dashboard/DashboardReadService.cs` -- `GetAdminTontinesAsync` (l.292) est le modèle ; `GetAdminMetricsAsync` (≈l.265-289) construit `DashAdminMetrics` ; constructeur à compléter avec `IProjetRepository` (Domain.ProjectManagement, `GetAllAsync` déjà trié par CreatedAt desc, AsNoTracking).
- `src/Application/Dashboard/DashboardDtos.cs` -- `DashTontineListItem` (l.103) modèle du nouveau `DashProjetListItem(Id, Nom, Statut, ParticipantsCount, Objectif, TotalCollecte, Progression, DateDebut, CreatedAt)` ; `DashAdminMetrics` (l.94) reçoit `ProjetsOuverts`.
- `src/Domain/ProjectManagement/Projet.cs` -- `Participants`, `Objectif`, `TotalCollecte` (paiements validés), `DateDebut`, `CreatedAt`, `Statut` (`StatutProjet { Brouillon, Ouvert, Clos, Annule }`).
- `src/Application/ProjectManagement/ProjetService.cs:190` -- `Progression(p)` (arrondi 1 décimale, 0 si objectif nul) : même règle à appliquer.
- `src/Api/Controllers/DashboardController.cs:81` -- endpoint `admin/tontines`, à dupliquer en `admin/projets`.
- `tests/PaymentIntegrationTests/DashboardReadServiceTests.cs` -- `Service()` construit le service avec des mocks ; à adapter au nouveau paramètre.
- `dashboard/app/api/admin/tontines/route.ts` -- modèle du proxy `app/api/admin/projets/route.ts`.
- `dashboard/lib/proxy.test.ts:82` -- table des routes proxy testées : ajouter `admin/projets`.
- `dashboard/app/admin/tontines/page.tsx` -- modèle de `app/admin/projets/page.tsx`.
- `dashboard/app/gestionnaire/projets/page.tsx:133` -- usage de `Badge` + `libelleStatutGroupe` pour le statut projet.
- `dashboard/components/Sidebar.tsx` -- `adminNav` : ajouter `{ label: "Projets", href: "/admin/projets", icon: "target" }` après Tontines.
- `dashboard/app/admin/page.tsx`, `dashboard/lib/types.ts:101` -- `AdminMetrics` + `Stat` « Projets ouverts ».

## Tasks & Acceptance

**Execution:**
- [x] `src/Application/Dashboard/DashboardDtos.cs` -- ajouter `DashProjetListItem` et `ProjetsOuverts` à `DashAdminMetrics` -- contrat de l'API.
- [x] `src/Application/Dashboard/DashboardReadService.cs` -- injecter `IProjetRepository`, `GetAdminProjetsAsync(page, pageSize)` dans l'interface et l'implémentation, compter les projets `Ouvert` dans les métriques -- liste et compteur.
- [x] `src/Api/Controllers/DashboardController.cs` -- `GET admin/projets` Admin seulement -- exposition.
- [x] `tests/PaymentIntegrationTests/DashboardReadServiceTests.cs` -- tests : champs mappés, ordre, objectif nul, compteur ProjetsOuverts -- matrice.
- [x] `tests/ApiTests` -- test d'autorisation : Admin 200, non-Admin 403 sur `/api/v1/dashboard/admin/projets` (suivre le modèle existant des tests d'endpoints admin s'il y en a, sinon le modèle des tests de contrôleur du projet) -- garde.
- [x] `dashboard/app/api/admin/projets/route.ts` + `dashboard/lib/proxy.test.ts` -- proxy et son test.
- [x] `dashboard/app/admin/projets/page.tsx` -- page liste (colonnes Nom, Statut, Participants, Objectif, Collecté, Progression, Début, Créé le ; nom = lien vers `/gestionnaire/projets/{id}`) -- affichage.
- [x] `dashboard/components/Sidebar.tsx`, `dashboard/app/admin/page.tsx`, `dashboard/lib/types.ts` -- entrée de menu et compteur ; test front de la page (rendu d'une ligne, état vide) et de la présence de « Projets » dans `liensDeLEspace("admin", …)`.

**Acceptance Criteria:**
- Given un Admin connecté, when il ouvre l'espace Administration, then le menu affiche « Projets » et /admin/projets liste « Projet Jeunesse Lumière Santé et Vie » avec 20 participants et 51,1 %.
- Given la liste, when l'Admin clique sur le nom, then le détail du projet s'ouvre.
- Given la vue d'ensemble admin, then un compteur « Projets ouverts » est affiché.

## Implementation Notes

- Liste et compteur lus via `IProjetRepository.GetAllAsync` (agrégat complet, paiements inclus) puis paginés en mémoire, comme les tontines ; adapté au volume actuel.
- La logique de la page est dans `dashboard/components/admin/ProjetsAdmin.tsx` (`chargerProjets`, `filtrerProjets`, `VueProjetsAdmin`) pour être testée sans navigateur ; `app/admin/projets/page.tsx` ne fait que l'afficher.
- Vérification : .NET Auth 61, Domain 457, Notification 63, PaymentIntegration 124, ApiTests 144 ; front web 264 + mobile 80 ; `npm run build` OK.

## Spec Change Log

## Review Triage Log

| # | Source | Constat | Verdict | Preuve / route |
|---|--------|---------|---------|----------------|
| 1 | blind, edge, gap | La recherche ne filtre que la page chargée (20 lignes) | low | 1 seul projet en production, même comportement que /admin/tontines ; corriger exige un paramètre `q` d'API (surface publique) — rejeté |
| 2 | blind | Recherche sensible aux accents (« lumiere ») | low | correction directe (normalize NFD) — patch |
| 3 | blind, edge | Erreur de fetch : « Chargement… » infini si fetch lève ; réponse non ok affichée comme « Aucun projet trouvé » | medium | `page.tsx:17-21` sans try/finally ni état d'erreur — patch |
| 4 | edge | Réponse d'une page précédente arrivant après la suivante | low | clic rapide improbable, garde ajoute de la complexité — rejeté |
| 5 | blind | Sous-titre « 0 projet(s) » pendant le chargement | low | correction directe — patch |
| 6 | blind | TotalCollecte peut-être non chargé par le dépôt réel | false | `ProjetRepository.Agregat()` inclut `Paiements` ; `TotalCollecte` = paiements validés |
| 7 | blind, edge | Chargement de tous les agrégats pour compter / paginer | low | volume actuel 1 projet, même schéma que les tontines — rejeté |
| 8 | blind | Le lien détail n'est pas vérifié pour l'Admin | false | middleware : /gestionnaire ouvert à tout compte authentifié ; `DetailsAsync` reçoit `Admin` |
| 9 | blind, gap | La page /admin/projets (fetch, mapping, recherche) n'a aucun test | medium | gap vérifié — patch : extraire la liste dans un composant testable et le tester avec fetch simulé |
| 10 | blind | Badges Brouillon/Clos/Annule non testés | false | `ui.tsx:100-102` et `STATUTS_TONTINE` couvrent les 4 statuts |
| 11 | blind | Dates DateDebut sans fuseau / createdAt en Z | false | DateDebut est une date civile lue en local (bon jour) ; createdAt converti à l'heure locale = jour local correct |
| 12 | blind | Sous-titre de la vue d'ensemble ne parle que des tontines | low | correction directe — patch |
| 13 | blind | Tests API faibles (>0), 401 non testé | low | le 401 est le comportement global [Authorize] ; assertions de ligne exactes déjà présentes — rejeté |
| 14 | edge | `Single()` dans le test API si >100 projets plus récents | false | le projet du test est créé juste avant et trié en tête (CreatedAt desc) |
| 15 | blind | Spec sans notes ni preuves de vérification | — | correctif = éditer la spec du build — rejeté (rempli à l'étape 5) |
| 16 | gap | Test front dépendant du fuseau (UTC-11) | low | CI et postes en UTC/UTC+1 — rejeté |
| 17 | gap | Tuile « Projets ouverts » non testée | low | page serveur à cookies ; une ligne typée, vérifiée en production — rejeté |

## Verification

**Commands:**
- `free -m` puis `scripts/test-par-lots.sh` -- expected: tous les projets de tests .NET verts.
- `make test-front` -- expected: tests web et mobile verts.
- `cd dashboard && npm run build` -- expected: build Next OK.
