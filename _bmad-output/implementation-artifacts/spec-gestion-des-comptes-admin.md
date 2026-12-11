---
title: 'Gestion des comptes par l''admin : liste, création, réinitialisation, fin des anciennes sessions'
type: 'feature'
created: '2026-12-11'
status: 'done'
baseline_commit: 'd4ff8d2b0dbd4000fcb6ea1f9123208b0943fb33'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Issu de la revue de `spec-comptes-crees-par-admin` (constats 16, 17, 18). Un membre qui oublie son mot de passe est bloqué : pas de SMS en production et aucun moyen pour l'admin de lui redonner un accès. Après un changement de mot de passe, les jetons d'accès déjà émis restent valables 24 h. Et l'admin n'a aucun écran pour voir, créer ou dépanner les comptes ; il en aura besoin pour créer plus tard les comptes des membres dont le numéro manque.

**Approach:** Une page web `/admin/comptes` (liste avec recherche par nom ou téléphone, création, réinitialisation, rôle, activer/désactiver) sur de nouveaux endpoints admin. Réinitialiser donne un nouveau mot de passe provisoire, remet le drapeau « à changer » et coupe toutes les sessions. Une « version de mot de passe » portée par le jeton coupe toutes les anciennes sessions à chaque changement ou réinitialisation.

## Boundaries & Constraints

**Always:** Admin seulement (`[Authorize(Roles="Admin")]`, `/admin` dans le middleware web). Réinitialisation : mot de passe provisoire saisi par l'admin ou généré par l'API (non ambigu, conforme aux règles), affiché une seule fois à l'admin, jamais journalisé. `Utilisateur.VersionMotDePasse` (entier, migration, défaut 0) incrémentée à chaque changement et réinitialisation ; claim `mdp_v` ; le middleware API refuse (401) un jeton dont la version est inférieure à la version courante. Version courante lue depuis Redis (cache invalidé à chaque changement), repli sur la base si Redis ne répond pas. Les refresh tokens sont révoqués aussi. Un Admin ne peut ni se désactiver ni se retirer le rôle Admin s'il est le dernier Admin actif. Chaque action admin est journalisée avec l'identifiant de l'Admin qui agit. Textes en français, page utilisable à 360 px.

**Never:** Pas de mot de passe dans les réponses de liste, les logs ou l'audit ; pas de SMS ; pas de suppression de compte (désactivation seulement).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Liste | GET `/api/v1/admin/utilisateurs?recherche=&page=` | id, nom, téléphone, rôle, actif, doitChanger, créé le ; paginé | N/A |
| Réinitialisation | POST `/api/v1/admin/utilisateurs/{id}/reinitialiser-mot-de-passe` {motDePasse?} | 200 {motDePasse} ; ancien mot de passe refusé ; prochaine connexion = changement forcé ; sessions existantes → 401 | id inconnu → 404 ; mot de passe faible → 400 |
| Activer/désactiver | PUT `.../{id}/actif` {actif} | compte désactivé ne se connecte plus, ses jetons → 401 | dernier Admin actif → 400 |
| Rôle | PUT `.../{id}/role` (existant) | inchangé | retirer le dernier Admin actif → 400 |
| Changement volontaire | PUT `/auth/mot-de-passe` sur l'appareil A | jeton de l'appareil B → 401 ; A reconnecté (déjà le cas) | N/A |
| Redis indisponible | version non en cache | lecture en base, requête servie | N/A |

</frozen-after-approval>

## Code Map

- `src/Domain/IdentityManagement/Utilisateur.cs` -- `VersionMotDePasse`, `ReinitialiserMotDePasse(hash)` (drapeau + version), `ChangerMotDePasse` incrémente aussi ; `Desactiver/Activer` existent.
- `src/Infrastructure/Persistence/Configurations/UtilisateurConfiguration.cs` + migration.
- `src/Infrastructure/Auth/JwtService.cs`, `IJwtService` -- claim `mdp_v` (même modèle que `mdp_a_changer`).
- `src/Api/Middleware/` -- contrôle de version (après authentification, à côté de `AccessTokenBlacklistMiddleware`) ; cache Redis via le multiplexer déjà enregistré.
- `src/Api/Controllers/AdminController.cs` -- GET liste, POST réinitialiser, PUT actif ; garde « dernier Admin » aussi dans `ChangerRoleCommandHandler`.
- `src/Application/IdentityManagement/Commands/` -- `ReinitialiserMotDePasse`, `ChangerActivation` ; `Queries/` -- `ListerUtilisateurs`. Réutiliser `MotDePasseValidationExtensions`, la génération de mot de passe de `scripts/import_classeur.py` (même alphabet) côté C#.
- `dashboard/app/admin/comptes/page.tsx` + routes `app/api/admin/utilisateurs/...` (modèle sûr de `app/api/projets/[[...path]]/route.ts`), entrée « Comptes » dans `components/Sidebar.tsx` (`adminNav`).

## Tasks & Acceptance

**Execution:**
- [x] Domaine + migration + jeton + middleware de version (+ cache).
- [x] Commandes/requête + endpoints admin + garde du dernier Admin.
- [x] Page web `/admin/comptes` (liste, recherche, créer, réinitialiser avec affichage unique du mot de passe, rôle, activer/désactiver).
- [x] Tests API de chaque ligne de la matrice ; tests unitaires domaine ; tests front de la page.

**Acceptance Criteria:**
- Given un membre connecté sur deux appareils, when l'admin réinitialise son mot de passe, then les deux sessions tombent et la reconnexion avec le provisoire impose le changement.

## Implementation Notes

## Spec Change Log

## Review Triage Log

| # | Constat (source) | Verdict | Preuve | Suite |
|---|---|---|---|---|
| 1 | Rôle retiré : l'ancien jeton garde les droits Admin (blind, edge) | medium | `ChangerRoleCommandHandler` ne touche ni version ni sessions | patch |
| 2 | Cache de session re-rempli avec un état périmé (blind, edge) | medium | lecture BD avant save puis `StringSet` après `InvaliderAsync` | patch (écrire l'état frais après save) |
| 3 | Annulation client après save → échec affiché (edge) | low | jeton d'annulation de la requête après la sauvegarde | patch (`CancellationToken.None`) |
| 4 | `sub` illisible → contrôle sauté (edge) | low | `TryParse` raté = `next()` | patch |
| 5 | Débordement de page (edge) | low | `(page-1)*taille` en int | patch (borne) |
| 6 | Recherche téléphone sur 1 chiffre / nom avec chiffre (blind) | low | branche `||` sur les chiffres | patch (≥ 4 chiffres) |
| 7 | Doc du générateur « ≥ 10 » contre règle 8 (blind) | low | commentaire vs validateur | patch |
| 8 | Deux générateurs, mot de passe envoyé du navigateur (blind, verif) | medium | `genererMotDePasse` côté web | patch (API génère et renvoie) |
| 9 | Trois routes web hors `proxyToApi` : session non vidée (verif) | medium | `admin/tontines`, `admin/alertes`, `relancer` | patch + test table ROUTES |
| 10 | Page : pas de redirection, ligne « vous » absente, réponses désordonnées, message persistant, mot de passe en aria-live (blind, edge) | medium | lecture de `page.tsx` | patch |
| 11 | `/admin` avale le 401 (verif) | low | `apiFetch(...).catch(() => null)` | patch |
| 12 | Invalidation à la promotion par l'amorçage non testée (verif) | medium | test sans service de session | patch |
| 13 | Exemption « Admin inactif » non épinglée (verif) | low | aucun test inactif | patch |
| 14 | Helpers de test modifiant la base sans invalider le cache (blind) | low | `ExecuteUpdateAsync` direct | patch |
| 15 | Tâche « tests front de la page » cochée sans test de page (blind, edge, verif) | medium | seuls des helpers testés | patch (logique extraite + testée, #8) |
| 16 | Ordre de tri doc/code (verif) | low | Nom puis Id vs doc | patch |
| 17 | Course « deux Admins se retirent mutuellement » (blind, edge) | low | contrôle puis save sans verrou | rejeté : un seul Admin en production, scénario improbable, protection = transaction sérialisable (complexité) |
| 18 | Refresh accepté si la révocation échoue (edge) | maybe-false | refresh tokens dans Redis : si Redis tombe, le refresh échoue aussi | rejeté (faible) |
| 19 | Refus « dernier Admin » en 400 par texte (blind) | low | style existant du contrôleur | rejeté (cohérent avec le code existant) |
| 20 | Actions admin seulement dans les logs, pas dans l'audit persistant (blind) | low | la spec demande la journalisation | rejeté (spec satisfaite) |
| 21 | Filtres par état/rôle, compteurs (blind) | low | fonctionnalité nouvelle | rejeté (hors intention) |
| 22 | Spec de mise en prod modifiée dans le diff (blind) | false | changement de suivi BMAD de l'orchestrateur, pas du code | rejeté |
| 23 | Déconnexion avec jeton périmé → 401 (verif) | low | le mobile finit déconnecté quand même | rejeté |

## Verification

**Commands:**
- `scripts/test-par-lots.sh` (vérifier `free -m`) -- expected: vert.
- `make test-front` -- expected: vert.
