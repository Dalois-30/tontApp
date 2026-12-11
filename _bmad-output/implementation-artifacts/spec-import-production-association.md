---
title: 'Import de production d''une association : comptes provisoires, téléphones fournis, bureau nommé'
type: 'feature'
created: '2026-12-11'
status: 'in-progress'
baseline_commit: 'e8e0c270bb9a7a6ba50c2a4a59203b2398027277'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `scripts/import_classeur.py` est pensé pour la démo : il invente des numéros (+2376900000NN) quand le classeur n'en a pas, suppose les comptes déjà créés et ne nomme pas le bureau. Le classeur réel `GESTION_COTISATIONS_V6` n'a aucun téléphone ; ils viennent d'une fiche papier.

**Approach:** Ajouter un mode production au script : un fichier de téléphones fourni (`--telephones fichier.csv`, lignes `reference;telephone`, ex. `M011;6XXXXXXXX`) ; création par l'Admin (endpoint de `spec-comptes-crees-par-admin`) d'un compte à mot de passe provisoire pour chaque membre ayant un numéro ; import du projet avec liaison aux comptes ; nomination du responsable et du trésorier (`--responsable M011 --tresorier M011`) ; écriture de la liste des accès dans un fichier privé.

**Décisions (porteur, 2026-12-11) :** le classeur fait foi pour les paliers et les paiements ; la fiche sert uniquement aux numéros. Gestionnaire désigné par le porteur = membre M011, responsable et trésorier. Super admin = le porteur lui-même (membre M019), compte Admin amorcé par configuration : le script le réutilise (409 = existant), ne lui génère pas de mot de passe.

## Boundaries & Constraints

**Always:** En mode `--telephones`, aucun numéro inventé : un membre absent du fichier devient participant sans compte (signalé dans le résumé). Numéros normalisés en +237 ; numéro invalide ou dupliqué → arrêt avant toute écriture. Mot de passe provisoire aléatoire (module `secrets`), conforme aux règles (≥ 10 caractères, majuscule, minuscule, chiffre), sans caractères ambigus (0/O, 1/l/I). Compte déjà existant → réutilisé, pas de nouveau mot de passe, noté « existant ». Fichier des accès (`--sortie-acces`, CSV `reference;nom;telephone;mot_de_passe`) créé en mode 600, jamais dans le dépôt. Arrêt si un projet du même nom existe déjà (pas de doublon). `--dry-run` montre tout sans écrire. Le mode démo actuel (sans `--telephones`) reste inchangé.

**Never:** Pas de mot de passe ni de téléphone réel affiché dans la sortie standard ou commité (données personnelles) ; pas de données de l'association dans le dépôt ni dans les tests (tests avec un classeur factice).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Import complet | classeur + téléphones (16 sur 20) + Admin connecté | 16 comptes (dont l'Admin réutilisé), 20 participants, paiements importés, M011 responsable + trésorier, fichier d'accès 600 | N/A |
| Membre sans numéro | M016 absent du fichier | participant sans compte, listé dans le résumé | N/A |
| Relance | projet du même nom existe | arrêt avant écriture | message clair |
| Fichier invalide | référence inconnue, numéro à 8 chiffres, doublon | arrêt avant écriture, ligne fautive citée | N/A |
| Responsable inconnu | `--responsable M099` ou sans compte | arrêt avant écriture | N/A |

</frozen-after-approval>

## Code Map

- `scripts/import_classeur.py` -- `telephone()` (fallback démo à neutraliser en mode prod), `lire()`, `main()` (login `--tel/--mdp`, POST `/projets`, `/ouvrir`, `/import` avec `telephone` si `--comptes`).
- POST `/api/v1/admin/utilisateurs` {telephone, nom, motDePasse, role} -- créé par la spec A (201 / 409).
- `src/Api/Controllers/GouvernanceController.cs` -- PUT `/api/v1/projets/{id}/gouvernance/roles` (Admin) : réattribuer responsable et trésorier ; lire `RoleRequest` pour la forme du corps.
- GET `/api/v1/projets` -- vérifier l'absence d'un projet homonyme.
- Le créateur du projet (l'Admin) devient responsable + trésorier par défaut : les réattribuer ensuite.

## Tasks & Acceptance

**Execution:**
- [ ] `scripts/import_classeur.py` -- options `--telephones`, `--sortie-acces`, `--responsable`, `--tresorier` ; validations avant écriture ; création des comptes ; import ; bureau ; résumé sans données sensibles.
- [ ] `scripts/test_import_classeur.py` (ou tests existants des scripts) -- classeur et fichier factices, API simulée : chaque ligne de la matrice.
- [ ] `docs/` ou docstring -- procédure d'import en production.

**Acceptance Criteria:**
- Given l'API locale (`make up api`) avec un Admin amorcé, when le script tourne sur un classeur factice, then un membre créé se connecte avec son mot de passe provisoire et doit le changer ; le responsable voit le projet dans `/gestionnaire`.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands:**
- `python3 -m pytest scripts/test_import_classeur.py` (ou le lanceur existant) -- expected: vert.
- `python3 scripts/import_classeur.py <factice.xlsx> --telephones <factice.csv> --dry-run` -- expected: résumé correct, aucune écriture.
