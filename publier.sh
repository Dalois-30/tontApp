#!/usr/bin/env bash
# Publier une version en production (poste de développement, jamais sur le serveur).
#
#   ./publier.sh            déploie master (à jour avec origin/master) sur https://cotisations.taps.cm
#   ./publier.sh --forcer   accepte de faire reculer la branche deploy de pronto (retour à une
#                           version plus ancienne ; préférer ./prod.sh revenir sur le serveur)
#
# Contrôles : arbre propre, branche master à jour avec origin/master, workflow deployer présent dans le
# commit, remote « pronto » (dépôt privé pronto625/tontapp, DEPLOIEMENT.md §1.2). Puis HEAD est
# poussé sur pronto:deploy : GitHub Actions construit les images manquantes et déploie
# (.github/workflows/deployer.yml).
set -euo pipefail
cd "$(dirname "$0")"

erreur() { echo "ERREUR : $*" >&2; exit 1; }

forcer=()
while [ $# -gt 0 ]; do
  case "$1" in
    --forcer) forcer=(--force-with-lease) ;;
    *) sed -n '2,6p' "$0"; exit 2 ;;
  esac
  shift
done

[ -z "$(git status --porcelain)" ] || erreur "arbre pas propre : committer ou ranger les changements d'abord."
[ "$(git symbolic-ref --short -q HEAD || true)" = master ] || erreur "publier depuis la branche master seulement (git checkout master)."
git remote get-url pronto >/dev/null 2>&1 || erreur "remote « pronto » absent (DEPLOIEMENT.md §1.2)."
git fetch -q origin master || erreur "git fetch origin master impossible (réseau, droits ?)."
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/master)" ] \
  || erreur "master n'est pas à jour avec origin/master (git pull, ou pousser d'abord ses commits)."
git cat-file -e HEAD:.github/workflows/deployer.yml 2>/dev/null \
  || erreur "ce commit n'a pas .github/workflows/deployer.yml : il ne peut pas être déployé."

echo "→ tontApp $(git rev-parse --short HEAD) → pronto (deploy)"
git fetch -q pronto || erreur "git fetch pronto impossible (réseau, droits ?)."
git push ${forcer[@]+"${forcer[@]}"} pronto HEAD:refs/heads/deploy \
  || erreur "envoi sur pronto refusé (branche deploy divergente : --forcer ; sinon réseau ou droits)."
echo "Déploiement lancé : suivre le workflow « deployer » (pronto625/tontapp, onglet Actions)."
