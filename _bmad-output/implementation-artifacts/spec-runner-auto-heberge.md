---
title: 'CI et déploiement sur un runner GitHub Actions auto-hébergé (poste de développement)'
type: 'chore'
created: '2026-12-11'
status: 'done'
baseline_commit: '61fa5fce364c5d93f6af42137a3556ed8038d77d'
context:
  - '{project-root}/DEPLOIEMENT.md'
  - '/home/toor/Project/FreeLance/AI/Agri/_bmad-output/implementation-artifacts/spec-runner-auto-heberge.md'
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problème :** le compte pronto625 n'a plus de minutes GitHub Actions. Le premier run de `deployer` sur pronto625/tontapp a vu tous ses travaux refusés (« recent account payments have failed or your spending limit needs to be increased »). Aucun déploiement n'est possible. Agri a déjà contourné ce problème avec un runner auto-hébergé sur le poste (`~/actions-runner-agri`, service `systemd --user`, x64, Kali, Docker 29 + buildx, sans shellcheck, Python système en PEP 668, sans sudo sans mot de passe, données Docker sous /home).

**Approche :**
- Même modèle qu'agri : un second runner sur le poste, `~/actions-runner-tontapp`, étiquette `tontapp`, enregistré sur pronto625/tontapp.
- Chaque travail de `ci.yml` et de `deployer.yml` choisit sa machine par la variable de dépôt `TONTAPP_RUNNER` (JSON) :
  - `["self-hosted","tontapp"]` sur pronto625 ;
  - absente : `ubuntu-latest` (dépôt d'origine Dalois-30, ou retour aux runners GitHub).
- Les travaux qui ont besoin d'outils absents du poste ou d'un pip interdit par PEP 668 tournent dans un conteneur :
  - tests Python de l'import (`openpyxl`, `pytest`) : `python:3.12-bookworm` ;
  - shellcheck + test de `prod.sh` : un conteneur Debian avec shellcheck installé par apt, ou l'image officielle shellcheck pour le lint.

## Boundaries & Constraints

**Toujours :**
- `runs-on: ${{ fromJSON(vars.TONTAPP_RUNNER || '"ubuntu-latest"') }}` sur chaque travail ; dans `ci.yml`, une PR venant d'un fork reste sur `ubuntu-latest`.
- Les étapes qui supposent un runner GitHub propre fonctionnent aussi sur le poste :
  - `setup-dotnet` et `setup-node` installent dans le cache d'outils du runner, pas dans le système ;
  - l'essai arm64 sous QEMU nettoie ses conteneurs, son réseau et ses volumes même en cas d'échec, avec des noms propres au run ;
  - aucun port hôte fixe qui pourrait entrer en conflit avec les conteneurs du poste (Postgres 5433 et Redis 6380 de dev, agri…).
- Disque : le builder buildx du travail est supprimé à la fin (`cleanup: true`) ; images d'essai et volumes supprimés à la fin du travail.
- DEPLOIEMENT.md : installer et démarrer le runner (même procédure qu'agri, adaptée), rôle de `TONTAPP_RUNNER`, retour aux runners GitHub, poste allumé pendant un déploiement, deux runners sur le même poste (agri et tontapp).
- Français d'abord.

**Jamais :**
- de nettoyage Docker global sur l'hôte : pas de `docker system prune`, ni de `docker image prune -a`, ni de `docker builder prune` hors du builder dédié, ni de `docker volume prune`. Le poste fait tourner d'autres conteneurs.
- d'IP de serveur ni de nom d'hôte réel dans les fichiers ou les commits.
- de changement de la logique de déploiement : fichiers envoyés, `prod.sh`, secrets, étiquettes d'images.

## I/O & Edge-Case Matrix

| Cas | Attendu |
|---|---|
| `TONTAPP_RUNNER` absente | tous les travaux sur `ubuntu-latest`, comme avant |
| `TONTAPP_RUNNER` = `["self-hosted","tontapp"]` | tous les travaux sur le poste |
| PR depuis un fork | `ubuntu-latest` |
| Échec de l'essai arm64 | journaux affichés, conteneurs, réseau et volumes du run supprimés |
| Deux runs l'un après l'autre sur le poste | aucun reste du précédent ne bloque (fichiers root du checkout, builder, conteneurs) |

</intent-contract>

## Tasks & Acceptance

- [x] `.github/workflows/ci.yml` : `runs-on` par variable sur chaque travail, tests Python et lint/test shell dans des conteneurs.
- [x] `.github/workflows/deployer.yml` : `runs-on` par variable, `cleanup: true` sur buildx, essai arm64 robuste sur un poste partagé.
- [x] `DEPLOIEMENT.md` : section runner auto-hébergé.
- [x] Vérification : actionlint propre ; puis enregistrement du runner, variable posée, run `deployer` complet réussi.

**Acceptance :** avec `TONTAPP_RUNNER` = `["self-hosted","tontapp"]`, un push sur `deploy` exécute les tests, construit et publie les deux images arm64 sur ghcr, passe l'essai arm64 et déploie sur le serveur, entièrement sur le poste.

## Spec Change Log

- Run réel sur le poste (run 48782562771, déployé avec succès le 2026-12-11) :
  - réseau du poste instable : le checkout par l'archive de l'API se bloquait → conteneur `buildpack-deps:bookworm-scm` (git) pour le travail `deploiement` ;
  - téléchargement de Node depuis GitHub bloqué → Node 24.13.0 officiel (SHA-256 vérifiée) déposé dans le cache d'outils du runner ;
  - `dotnet restore` bloqué une fois sur une connexion morte → relance du travail ;
  - export du cache en `mode=max` (près d'1 Go par image) trop lourd pour la connexion montante → `mode=min`.
- Contrôle de couverture du domaine (`scripts/check-domain-coverage.py`) : lit le rapport fusionné de ReportGenerator (85,4 %) au lieu d'additionner les rapports bruts (34 %).

## Review Triage Log

| # | Constat (source) | Verdict | Preuve | Suite |
|---|---|---|---|---|
| 1 | PR d'un fork supprimé : `head.repo` nul, part sur le poste (blind, edge) | high | garde sur `.fork` | patch (`full_name != repository`) |
| 2 | `android-apk` installerait SDK et caches Gradle sur le poste (blind, edge, verif) | medium | aucun conteneur | patch (reste sur ubuntu-latest) |
| 3 | `-e SC2015` vaut pour les trois scripts (blind, verif) | low | une seule ligne en cause | patch (désactivation sur la ligne de `prod.sh`) |
| 4 | Post-checkout en root après le chown (edge) | medium | ordre des étapes post | patch (`persist-credentials: false`) |
| 5 | `DOTNET_INSTALL_DIR` force un téléchargement sur ubuntu-latest (blind) | low | variable inconditionnelle | patch |
| 6 | Conteneur planté : message trompeur et 10 min d'attente (blind, edge) | low | `attendre` | patch |
| 7 | Nettoyage : image déjà présente supprimée ; échecs muets (edge, verif) | medium | `|| true` partout | patch (liste avant tirage + avertissement) |
| 8 | Doc : python3, images après interruption, entretien, groupe docker, chown utilisateur:groupe, `REGISTRE` (blind, edge) | low | §7 | patch |
| 9 | Vérification réelle du run sur le poste (verif) | — | tâche non cochée | faite à l'installation du runner |
| 10 | Factorisation des blocs répétés par ancres YAML (blind) | low | cosmétique ; ancres mal prises en charge par les outils | rejeté |
| 11 | `*.idsig` hors sujet (blind) | low | fichier d'apksigner | commit séparé |
