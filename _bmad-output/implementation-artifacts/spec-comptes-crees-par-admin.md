---
title: 'Comptes créés par l''administration, mot de passe provisoire à changer à la première connexion'
type: 'feature'
created: '2026-12-11'
status: 'done'
baseline_commit: '446c7170035d9c342709a9c1cd4a0af92e71aeee'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** En production il n'y a pas de fournisseur SMS : l'inscription (register + code OTP) est impossible, et il n'existe aucun moyen de créer le premier administrateur ni les comptes des membres de l'association « Projet Jeunesse Lumière Santé et Vie ». Personne ne peut non plus changer son mot de passe.

**Approach:** Le super admin (rôle `Admin`) crée un compte (téléphone, nom, mot de passe provisoire, rôle) par l'API, sans OTP ; le compte porte le drapeau `DoitChangerMotDePasse`. À la première connexion (web et mobile), l'utilisateur ne peut rien faire d'autre que choisir son mot de passe. Le premier Admin est créé au démarrage depuis la configuration s'il n'en existe aucun. Ensuite chacun peut changer son mot de passe depuis son profil, en donnant l'ancien.

## Boundaries & Constraints

**Always:** Mot de passe provisoire à changer obligatoirement à la première connexion (décision finale du porteur, 2026-12-11). Tant que `DoitChangerMotDePasse` est vrai, l'API refuse tout sauf le changement de mot de passe, la déconnexion et le rafraîchissement (403 code `MOT_DE_PASSE_A_CHANGER`) ; le jeton et la réponse de login portent l'information pour que web et mobile ouvrent directement l'écran de changement. Le nouveau mot de passe doit différer du provisoire ; le changement lève le drapeau. Le compte Admin amorcé par configuration n'a pas le drapeau. Mêmes règles de mot de passe que l'inscription (8 caractères, majuscule, minuscule, chiffre). Téléphone au format E.164 (+237…). Compte créé actif. Création idempotente côté appelant : un téléphone déjà pris renvoie 409 sans rien modifier. Après un changement de mot de passe, les jetons de rafraîchissement de l'utilisateur sont révoqués. Textes visibles en français.

**Never:** Pas de mot de passe dans les journaux, l'audit ou les réponses. Pas de réinitialisation par SMS. Pas de modification directe en base (`psql`) pour créer des comptes ou des rôles en prod. Pas de compte Admin par défaut codé en dur.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Création par Admin | POST `/api/v1/admin/utilisateurs` {telephone, nom, motDePasse, role?} | 201 {id} ; connexion possible tout de suite | N/A |
| Téléphone déjà pris | même téléphone | 409 | rien n'est modifié |
| Non-Admin | jeton Membre/Gestionnaire | 403 | N/A |
| Mot de passe faible / rôle inconnu | « abc », role « Chef » | 400 avec message français | N/A |
| Amorçage | aucun Admin + `Amorcage__AdminTelephone/Nom/MotDePasse` | Admin créé une fois au démarrage | config absente ou Admin existant → rien ; téléphone existant non Admin → promu Admin, mot de passe inchangé |
| Première connexion | login d'un compte créé par l'Admin | 200 avec `doitChangerMotDePasse: true` ; web → `/profil/mot-de-passe` ; mobile → écran de changement, pas de retour possible | tout autre appel API → 403 `MOT_DE_PASSE_A_CHANGER` |
| Changement de mot de passe | PUT `/api/v1/auth/mot-de-passe` {ancien, nouveau} | 204 ; l'ancien ne marche plus ; sessions rafraîchies révoquées | ancien faux → 400 « Mot de passe actuel incorrect » ; nouveau faible ou identique → 400 |

**Décision (porteur, 2026-12-11) — accès des membres :** les deux. L'APK Android (pointé sur https://cotisations.taps.cm) est distribué tout de suite ; un espace membre web suit dans une spec séparée (`spec-espace-membre-web`). Ici, le changement forcé et le profil existent donc sur les deux supports.

</frozen-after-approval>

## Code Map

- `src/Domain/IdentityManagement/Utilisateur.cs` -- ajouter `ChangerMotDePasse(string hash)` (lève le drapeau), propriété `DoitChangerMotDePasse` + migration EF (défaut false pour les comptes existants) ; `Create(..., role)` existe déjà.
- `src/Application/IdentityManagement/Commands/RegisterUtilisateur/` -- commande sans OTP existante mais non exposée : base de `CreerCompte` (ajouter rôle, validateur, 409 « existe déjà »).
- `src/Application/IdentityManagement/Commands/InscrireUtilisateur/InscrireUtilisateurCommandValidator.cs` -- règles de mot de passe à factoriser (extension dans `Validators/`) et réutiliser.
- `src/Application/IdentityManagement/Commands/ChangerRole/ChangerRoleCommandHandler.cs` -- modèle de parsing du rôle.
- `src/Application/IdentityManagement/Services/IPasswordHasher.cs`, `IRefreshTokenService.cs` -- hash/vérif, révocation.
- `src/Api/Controllers/AdminController.cs` -- `[Authorize(Roles="Admin")]`, y ajouter POST `utilisateurs`.
- `src/Api/Controllers/AuthController.cs` -- y ajouter PUT `mot-de-passe` (`[Authorize]`, utilisateur = claim sub) ; login/refresh renvoient `doitChangerMotDePasse`.
- `IJwtService` + `ConnecterUtilisateurCommandHandler` -- claim `mdp_a_changer` ; filtre/middleware API qui applique le 403 hors liste blanche.
- `dashboard/middleware.ts`, `dashboard/app/login/page.tsx` -- redirection forcée vers `/profil/mot-de-passe` tant que le claim est présent.
- `mobile/src/navigation/` (pile auth/app) -- écran de changement imposé avant `AppStack`.
- `src/Api/Program.cs` / `src/Infrastructure/DependencyInjection.cs` -- service hébergé d'amorçage de l'Admin.
- `dashboard/app/` -- nouvelle page `/profil` (formulaire ancien/nouveau/confirmation) + route `app/api/profil/mot-de-passe/route.ts` via `lib/proxy.ts` ; lien « Mon profil » dans `components/Sidebar.tsx`.
- `mobile/src/screens/app/ProfilScreen.tsx` -- bouton « Changer mon mot de passe » → nouvel écran `ChangerMotDePasseScreen` déclaré dans `navigation/AppStack.tsx` et `navigation/types.ts` ; appel via `services/apiClient.ts`.
- `scripts/demo.sh` -- remplacer register+OTP+psql par l'endpoint admin quand un Admin existe (amorçage par config).
- Tests : `tests/DomainUnitsTest`, `tests/AuthHandlerTests`, `tests/ApiTests` ; front : `make test-front`.

## Tasks & Acceptance

**Execution:**
- [x] `src/Domain/IdentityManagement/Utilisateur.cs` -- `ChangerMotDePasse` -- domaine.
- [x] `src/Application/IdentityManagement/Commands/CreerCompte/*` -- commande + handler + validateur (règles partagées) -- création sans OTP avec rôle.
- [x] `src/Application/IdentityManagement/Commands/ChangerMotDePasse/*` -- vérifie l'ancien, hash le nouveau, révoque les refresh tokens.
- [x] `src/Api/Controllers/AdminController.cs`, `AuthController.cs` -- endpoints et codes HTTP de la matrice.
- [x] `src/Infrastructure/.../AmorcageAdmin.cs` + enregistrement -- amorçage idempotent depuis `Amorcage__*`.
- [x] `dashboard/app/profil/page.tsx`, `dashboard/app/api/profil/mot-de-passe/route.ts`, `components/Sidebar.tsx` -- profil web.
- [x] `mobile/src/screens/app/ChangerMotDePasseScreen.tsx`, `ProfilScreen.tsx`, navigation -- profil mobile.
- [x] `scripts/demo.sh` -- comptes via l'endpoint admin.
- [x] Tests unitaires/API de chaque ligne de la matrice ; tests front du formulaire web et de l'écran mobile.

**Acceptance Criteria:**
- Given une base vide et `Amorcage__*` renseignés, when l'API démarre deux fois, then un seul Admin existe et il se connecte sur le web, arrive sur `/admin`.
- Given un membre créé par l'Admin, when il se connecte (web ou mobile), then il ne voit que l'écran de changement ; après changement il arrive sur son espace, et la reconnexion marche avec le nouveau mot de passe et échoue avec le provisoire.
- Given un membre ayant déjà changé, when il change de nouveau depuis Profil, then même résultat sans écran forcé.

## Implementation Notes

- `RegisterUtilisateurCommand` (inutilisée) supprimée au profit de `CreerCompte` ; règles de mot de passe partagées dans `MotDePasseValidationExtensions`.
- `/api/v1/auth/login` ajouté à la liste blanche du middleware (reconnexion après changement).
- Ancien amorçage `ADMIN_PHONE/ADMIN_PASSWORD` remplacé par `Amorcage__*` (`AMORCAGE_ADMIN_*` dans les compose).
- Vérifié : .NET (DomainUnitsTest 451, AuthHandlerTests 35, NotificationTests 63, PaymentIntegrationTests 119, ApiTests 103), web 114, mobile 74, `next build`, parcours web réel en Chromium 360 px.

## Spec Change Log

## Review Triage Log

| # | Constat (source) | Verdict | Preuve | Suite |
|---|---|---|---|---|
| 1 | Amorçage : promotion sans lever le drapeau ni réactiver (edge, blind) | medium | `AmorcageAdmin.cs` chemin `existant` n'appelle que `ChangerRole` | patch |
| 2 | Amorçage : « Admin existant » compte les inactifs (edge, blind) | low | `AnyAsync(Role==Admin)` sans `EstActif` | patch (correction directe) |
| 3 | Amorçage : tout `DbUpdateException` pris pour une course (edge) | medium | `catch (DbUpdateException)` sans filtre | patch |
| 4 | CreerCompte : course → 500 au lieu de 409 (edge, blind) | medium | contrôle puis insertion sans capture 23505 | patch |
| 5 | Création de compte non attribuée à l'Admin (blind) | low | log sans identifiant du créateur | patch |
| 6 | Changement de mot de passe : devinette illimitée de l'ancien (edge, blind) | medium | pas d'`ILoginAttemptService` dans le handler | patch |
| 7 | Révocation après sauvegarde : échec Redis = erreur alors que changé (edge) | low | `RevokeAsync` après `SaveChangesAsync` | patch |
| 8 | `InvalidOperationException` → 400 avec message brut (blind) | low | catch sans filtre dans `AuthController` | patch |
| 9 | Mobile : échec de reconnexion → « changé » puis déconnexion muette (edge, blind, verif) | medium | `useAuth` renvoie `true` après `clearAuth` | patch |
| 10 | Câblage réel du service d'amorçage non testé (verif) | medium | `ApiFactory` retire les hosted services | patch |
| 11 | Claim `mdp_a_changer` jamais vérifié sur un vrai jeton (verif) | medium | tests front sur jetons forgés | patch |
| 12 | Transitions du store mobile non testées ; tâche « tests écran mobile » cochée (verif, blind) | medium | seuls les helpers purs sont testés | patch |
| 13 | Bases `vierge_<guid>` jamais supprimées (blind) | low | `BaseViergeAsync` sans DROP | patch |
| 14 | `demo.sh` : rôle non appliqué sur 409, mot de passe admin supposé, sortie muette (blind, edge) | low | lecture de `compte()` | patch |
| 15 | Anciennes variables `ADMIN_PHONE/ADMIN_PASSWORD` ignorées sans signal (edge) | low | bloc supprimé de `Program.cs` | patch (avertissement) |
| 16 | Jetons d'accès encore valides 24 h après un changement (blind, edge) | medium | seul le refresh est révoqué ; conforme à la spec mais faille réelle | hors spec : spec A2 traitée immédiatement après, pas de report |
| 17 | Aucune récupération de compte (mot de passe oublié) (blind) | medium | antérieur au changement (pas de reset avant) | spec A2 immédiatement après, pas de report |
| 18 | Jeton périmé portant `mdp_a_changer` après changement ailleurs (edge) | low | le client garde l'ancien jeton jusqu'à reconnexion ; rafraîchissement le corrige | traité avec A2 (version de mot de passe dans le jeton) |
| 19 | Données réelles dans les specs B et C (blind) | medium | numéro et IP présents | corrigé directement dans ces specs (autres specs) |
| 20 | Sections de suivi vides, décisions non notées (blind) | low | Implementation Notes vides | complété à la présentation |
| 21 | Libellé de rôle remplacé par « Mon profil » dans la barre latérale (blind) | low | cosmétique, rôle visible sur `/profil` | rejeté (peu de gêne, choix d'ergonomie) |
| 22 | Mobile n'accepte que `"true"` pour le claim (blind) | false | le claim est toujours émis en chaîne `"true"` par `JwtService` ; le test 11 le verrouille | rejeté |

## Verification

**Commands:**
- `scripts/test-par-lots.sh` -- expected: tous les projets .NET verts (vérifier `free -m` avant).
- `make test-front` -- expected: web et mobile verts.
