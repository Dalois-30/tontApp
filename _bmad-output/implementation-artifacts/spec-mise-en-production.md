---
title: 'Mise en production sur cotisations.taps.cm (images GitHub Actions, serveur sans source)'
type: 'chore'
created: '2026-12-11'
status: 'done'
baseline_commit: 'd4ff8d2b0dbd4000fcb6ea1f9123208b0943fb33'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** tontApp n'a jamais été déployé : la compose actuelle expose Postgres/Redis/pgAdmin (admin/admin), suppose un build sur place et un VM Azure (`deploy.sh`). L'association « Projet Jeunesse Lumière Santé et Vie » doit l'utiliser sur https://cotisations.taps.cm.

**Approach:** Reprendre la méthode éprouvée de la plateforme agricole (dépôt agri-platform : `.github/workflows/deployer.yml`, `prod.sh`, `DEPLOIEMENT.md`) : GitHub Actions du dépôt privé `pronto625/tontapp` construit les images arm64 sur push de la branche `deploy`, les publie sur `ghcr.io/pronto625/tontapp/{api,dashboard}`, dépose compose + script dans `~/tontapp/.arrivee/` du serveur et lance `prod.sh deployer`. Le serveur n'a ni source, ni git, ni build.

## Boundaries & Constraints

**Always:** Serveur Oracle partagé ARM64 (accès SSH et IP hors dépôt, dans les secrets GitHub et les notes privées) : ne toucher à aucun autre conteneur, réseau ou volume ; projet compose `tontapp`, volumes `tontapp_*`. Exposition uniquement via le Traefik de l'hôte (réseau externe `traefik-public`, entrypoint `websecure`, certresolver `mytlschallenge`) : `Host(cotisations.taps.cm) && PathPrefix(/api/v1)` → api:8080 ; le reste → dashboard:3000. Aucun port hôte. `/hangfire`, `/metrics`, `/health` non publics. Secrets uniquement dans `~/tontapp/.env` (modèle `deploiement/env.exemple` sans valeur) et dans les secrets GitHub de l'environnement `production`. API derrière proxy : en-têtes transmis acceptés depuis le réseau docker (IP client réelle pour le limiteur et l'audit), pas de redirection HTTPS interne. Images épinglées par étiquette de contenu ; `prod.sh deployer` sauvegarde la base avant de changer d'image, vérifie la santé et sinon revient ; `prod.sh revenir|status|backup|logs`. Sauvegarde quotidienne `pg_dump` compressée par timer systemd (pas de cron sur le serveur), 14 jours conservés dans `/var/backups/tontapp`. Actions tierces épinglées par commit. Documentation en français (`DEPLOIEMENT.md`).

**Never:** Pas de `git pull` ni `docker build` sur le serveur. Pas de pgAdmin, Grafana, Prometheus ni conteneur worker séparé en prod (Hangfire tourne dans l'API). Pas de secret dans le dépôt, les logs Actions ou les images. Ne pas modifier `docker-compose.yml` de développement au point de casser `make up`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Premier déploiement | push `deploy`, `.env` présent | api + dashboard + postgres + redis sains ; https://cotisations.taps.cm répond | `.env` absent → arrêt avant tout changement |
| Image déjà publiée | même contenu | pas de reconstruction | registre injoignable → échec explicite |
| Nouvelle version défaillante | santé KO après démarrage | retour automatique aux images précédentes, base sauvegardée | message `./prod.sh revenir` |
| Mobile | APK appelant `https://cotisations.taps.cm/api/v1/...` | API atteinte | N/A |

</frozen-after-approval>

## Code Map

- `docker-compose.yml`, `deploy.sh` -- état actuel (dev/Azure), ne pas réutiliser tel quel ; `deploy.sh` Azure devient obsolète → le retirer ou le remplacer.
- `src/Api/Dockerfile`, `dashboard/Dockerfile` -- base des images ; dashboard : `NEXT_PUBLIC_API_URL` est figé au build (utilisé seulement côté serveur dans `dashboard/lib/api.ts`) → build-arg `http://api:8080`. `next.config.mjs` déjà `output: "standalone"`.
- `src/Api/Program.cs` -- migrations au démarrage (l.~117), amorçage Admin, `UseHttpsRedirection`, rate limiter : ajouter ForwardedHeaders (réseau docker de confiance) et désactiver la redirection HTTPS hors dev.
- `.github/workflows/ci.yml` -- réutiliser comme job `tests` (`workflow_call`).
- Référence agri : `deployer.yml` (étiquette de contenu, imagetools, buildx, qemu, scp vers `.arrivee`, ssh avec empreinte d'hôte), `prod.sh` (deployer/revenir/backup), `DEPLOIEMENT.md`.

## Tasks & Acceptance

**Execution:**
- [x] `deploiement/docker-compose.prod.yml` -- 4 services, labels Traefik, healthchecks, réseaux `tontapp` + `traefik-public` (externe).
- [x] `deploiement/env.exemple` -- toutes les variables (POSTGRES_*, REDIS_PASSWORD, JWT_SECRET_KEY, Amorcage/admin, images).
- [x] `deploiement/prod.sh` -- deployer/revenir/status/backup/logs, idempotent.
- [x] `deploiement/tontapp-backup.service` + `.timer` -- sauvegarde quotidienne.
- [x] `.github/workflows/deployer.yml` (+ `ci.yml` en `workflow_call`) -- build arm64, ghcr, dépôt et déploiement SSH.
- [x] `src/Api/Program.cs` -- forwarded headers, pas de redirection HTTPS derrière proxy ; test associé.
- [x] `publier.sh` -- pousse HEAD sur `pronto:deploy` après contrôles (arbre propre).
- [x] `DEPLOIEMENT.md` -- préparation unique (DNS A `cotisations` → IP du serveur, non proxifié, dépôt pronto625, secrets, `.env`, timer), publier, revenir, restaurer.
- [x] `mobile/eas.json` ou script APK -- profil `production` avec `EXPO_PUBLIC_API_URL=https://cotisations.taps.cm`.

**Acceptance Criteria:**
- Given le dépôt, when `docker compose -f deploiement/docker-compose.prod.yml config` est lancé avec `env.exemple` rempli de valeurs factices, then la configuration est valide, sans port hôte.
- Given `actionlint` et `shellcheck`, when ils passent sur le workflow et les scripts, then aucune erreur.

## Implementation Notes

- **Alias `tontapp-api`** : le tableau de bord joint l'API par `http://tontapp-api:8080` (alias sur le réseau interne), pas `http://api:8080` : sur le réseau partagé `traefik-public`, « api » pourrait résoudre le service d'une autre application. Le build-arg `NEXT_PUBLIC_API_URL` passé par le workflow vaut donc `http://tontapp-api:8080` (défaut du Dockerfile : `http://api:8080`, inchangé pour le reste).
- **Image API sur Ubuntu, plus Alpine** : QuestPDF 2025.x ne fournit pas de bibliothèque native `linux-musl-arm64` (seulement `linux-arm64` glibc). Runtime `aspnet:10.0`, étape SDK sur `$BUILDPLATFORM` avec compilation croisée `-a $TARGETARCH` (pas de .NET sous QEMU). Le tableau de bord, lui, se construit sous QEMU.
- **Retour arrière par images seulement** : `prod.sh` garde les images du déploiement réussi précédent dans `.images-precedentes` et ne touche jamais aux secrets de `.env` ; `revenir` échange les deux versions.
- **Forwarded headers** : `Api.Security.ProxyInverse` ne fait confiance qu'à la boucle locale et aux réseaux de `Proxy:ReseauxDeConfiance` (CIDR, erreur claire au démarrage si mal formé). En production, `prod.sh` relit l'adresse du conteneur Traefik (`TRAEFIK_CONTENEUR`, défaut `traefik-traefik-1`) sur `TRAEFIK_NETWORK` à chaque déploiement et `up`, l'écrit dans `.env` (`TONTAPP_PROXY_DE_CONFIANCE=<ip>/32`), passée à l'API en `Proxy__ReseauxDeConfiance__0`. `ForwardLimit = 1`. Redirection HTTPS seulement en développement.
- `deploy.sh` (Azure) supprimé ; `docker-compose.yml` laissé tel quel (commentaire « pas pour la production ») ; `ci.yml` exclut la branche `deploy` en push et saute l'APK et l'image amd64 quand il est appelé par `deployer.yml`.
- **Node épinglé `24.13.0-alpine`** dans `dashboard/Dockerfile` (comme `.nvmrc`) : avec `node:24-alpine` actuel, le npm plus récent refuse `package-lock.json` (`@emnapi/*` manquants) et `npm ci` échoue.
- Vérification locale (amd64, registre local, projet `tontapp-essai`) : premier déploiement, redéploiement identique, nouvelle version, version défaillante (retour automatique), `revenir` ×2, registre/image introuvable (rien modifié), `.env` absent, restauration d'une sauvegarde : tous conformes.
- Mobile : profil EAS `production` → `https://cotisations.taps.cm`, nouveau profil `production-apk` ; `make mobile-apk MOBILE_API_URL=…`.

- **Revue (itération 1)** : sauvegarde avant installation des fichiers ; images inchangées sans `up` si compose identique ; nettoyage des anciennes images ; `.arrivee/` seulement depuis le workflow ; secrets alphanumériques ; registre par le `GITHUB_TOKEN` du travail (plus de jeton personnel), `revenir` sans registre ; garde `refs/heads/deploy`, paquet absent → construction, essai arm64 des images sous QEMU ; `scripts/test-prod-sh.sh` (faux docker) et shellcheck dans `ci.yml` ; `make mobile-apk-release` signé (apksigner, keystore hors dépôt).

## Spec Change Log

## Review Triage Log

| # | Constat (source) | Verdict | Preuve | Suite |
|---|---|---|---|---|
| 1 | Fichiers installés avant la sauvegarde ; chemin « images inchangées » relance `up` sans sauvegarde (blind) | medium | ordre `telecharger → installer → sauvegarder` | patch |
| 2 | Anciennes images jamais supprimées (blind) | medium | pas de prune ; disque du serveur à 84 % | patch |
| 3 | Étiquette d'image API hors fichiers de build racine (blind) | medium | hash de `src/` et `.dockerignore` seulement | patch |
| 4 | Confiance à toutes les plages privées sur un réseau partagé (blind, edge, verif) | high | `ReseauxParDefaut` ; autres conteneurs sur `traefik-public` | patch (IP du Traefik de l'hôte seulement) |
| 5 | Images arm64 jamais démarrées avant la prod (blind) | medium | build arm64 seul, tests sur amd64 | patch (essai sous QEMU) |
| 6 | Caractères des secrets non contrôlés (blind) | low | `controler_env` | patch |
| 7 | `env.exemple` : mauvais § et `cp` impossible (blind, edge) | low | fichier non déployé | patch |
| 8 | APK debug présenté comme production (blind) | medium | `assembleDebug` | patch (cible release signée) |
| 9 | Doc : tests lancés, empreinte, concurrence (blind, edge) | low | écarts doc/CI | patch |
| 10 | `prod.sh` sans aucun test ni lint en CI (blind, verif) | medium | aucun appel en CI | patch (faux docker + shellcheck) |
| 11 | Câblage réel des en-têtes transmis non testé (verif) | medium | tests sur middleware isolé | patch |
| 12 | `workflow_dispatch` depuis n'importe quelle branche (edge) | medium | pas de garde sur la ref | patch |
| 13 | Premier build : registre « denied » pour un paquet absent (edge) | high | seul « manifest unknown / not found » accepté | patch |
| 14 | `.arrivee` périmé utilisé en manuel ; PRECEDENTES non validé (edge) | low | lecture de `prod.sh` | patch |
| 15 | Délai du job = délai SSH (edge) | medium | 30 min des deux côtés | patch |
| 16 | `publier.sh` sous bash < 4.4 (edge) | low | tableau vide sous `set -u` | patch |
| 17 | CIDR mal formé → 500 à chaque requête (edge, blind) | low | `IPNetwork.Parse` | patch (erreur claire au démarrage) |
| 18 | Sauvegardes hors serveur et alerte d'échec absentes (blind) | medium | 14 jours sur le même serveur | hors intention : destination à choisir par le porteur (question posée à la fin), pas de report silencieux |
| — | Ajout de l'orchestrateur : pas de jeton ghcr permanent disponible | — | copie du jeton d'agri refusée | connexion ghcr par `GITHUB_TOKEN` du job |

## Verification

**Commands:**
- `docker compose -f deploiement/docker-compose.prod.yml --env-file <factice> config -q` -- expected: OK.
- `shellcheck deploiement/prod.sh publier.sh` ; `actionlint` (si disponible) -- expected: propre.
- `scripts/test-par-lots.sh` (vérifier `free -m`) -- expected: vert après le changement de `Program.cs`.
