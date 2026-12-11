---
title: 'Mise en production sur cotisations.taps.cm (images GitHub Actions, serveur sans source)'
type: 'chore'
created: '2026-12-11'
status: 'in-progress'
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
- [ ] `deploiement/docker-compose.prod.yml` -- 4 services, labels Traefik, healthchecks, réseaux `tontapp` + `traefik-public` (externe).
- [ ] `deploiement/env.exemple` -- toutes les variables (POSTGRES_*, REDIS_PASSWORD, JWT_SECRET_KEY, Amorcage/admin, images).
- [ ] `deploiement/prod.sh` -- deployer/revenir/status/backup/logs, idempotent.
- [ ] `deploiement/tontapp-backup.service` + `.timer` -- sauvegarde quotidienne.
- [ ] `.github/workflows/deployer.yml` (+ `ci.yml` en `workflow_call`) -- build arm64, ghcr, dépôt et déploiement SSH.
- [ ] `src/Api/Program.cs` -- forwarded headers, pas de redirection HTTPS derrière proxy ; test associé.
- [ ] `publier.sh` -- pousse HEAD sur `pronto:deploy` après contrôles (arbre propre).
- [ ] `DEPLOIEMENT.md` -- préparation unique (DNS A `cotisations` → IP du serveur, non proxifié, dépôt pronto625, secrets, `.env`, timer), publier, revenir, restaurer.
- [ ] `mobile/eas.json` ou script APK -- profil `production` avec `EXPO_PUBLIC_API_URL=https://cotisations.taps.cm`.

**Acceptance Criteria:**
- Given le dépôt, when `docker compose -f deploiement/docker-compose.prod.yml config` est lancé avec `env.exemple` rempli de valeurs factices, then la configuration est valide, sans port hôte.
- Given `actionlint` et `shellcheck`, when ils passent sur le workflow et les scripts, then aucune erreur.

## Implementation Notes

## Spec Change Log

## Review Triage Log

## Verification

**Commands:**
- `docker compose -f deploiement/docker-compose.prod.yml --env-file <factice> config -q` -- expected: OK.
- `shellcheck deploiement/prod.sh publier.sh` ; `actionlint` (si disponible) -- expected: propre.
- `scripts/test-par-lots.sh` (vérifier `free -m`) -- expected: vert après le changement de `Program.cs`.
