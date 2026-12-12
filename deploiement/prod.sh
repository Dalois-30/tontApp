#!/usr/bin/env bash
# Exploitation de tontApp en production (https://cotisations.taps.cm). Voir DEPLOIEMENT.md.
#
# Sur le serveur, ~/tontapp ne contient que docker-compose.yml, .env, ce script et les unités
# systemd de sauvegarde : ni source, ni git, ni construction. Les images viennent de ghcr.io,
# construites par GitHub Actions (.github/workflows/deployer.yml), qui dépose les nouveaux fichiers
# dans ~/tontapp/.arrivee/ : ils ne remplacent ceux de ~/tontapp qu'une fois contrôlés.
#
#   ./prod.sh deployer <fichier-images>  contrôles, téléchargement, sauvegarde de la base, nouvelles
#                        images, santé ; en cas d'échec, retour automatique aux images précédentes
#   ./prod.sh revenir    retour aux images du déploiement précédent (et inversement si relancé),
#                        sans registre : images locales (gardées par le nettoyage)
#   ./prod.sh up         démarrer les services avec les images de .env (adresse du Traefik relue)
#   ./prod.sh status     état des services, images en service, dernière sauvegarde
#   ./prod.sh logs [svc] journaux (suivi)
#   ./prod.sh backup     sauvegarde de la base (pg_dump compressé) dans $BACKUP_DIR, 14 jours gardés,
#                        et copie hors du serveur (R2) si les clés R2_* de .env sont remplies
set -Eeuo pipefail
umask 077
APPEL=$PWD                       # un <fichier-images> relatif se rapporte au dossier d'appel
ICI=$(cd "$(dirname "$0")" && pwd)
# Lancé depuis ~/tontapp/.arrivee/ (workflow) : on travaille dans ~/tontapp, avec les fichiers déposés.
# Lancé à la main (~/tontapp/prod.sh) : un .arrivee/ resté d'un essai précédent est ignoré.
DEPUIS_ARRIVEE=""
if [ "$(basename "$ICI")" = .arrivee ]; then cd "$ICI/.."; DEPUIS_ARRIVEE=1; else cd "$ICI"; fi

erreur() { echo "ERREUR : $*" >&2; exit 1; }

[ -f .env ] || erreur "$PWD/.env absent : rien n'a été modifié. Le créer en y collant deploiement/env.exemple du dépôt, puis le remplir (DEPLOIEMENT.md §1.5)."

PROJET=tontapp
ARRIVEE=.arrivee
REUSSI=.deploiement-reussi        # marque : le dernier déploiement (ou retour) est arrivé au bout
PRECEDENTES=.images-precedentes   # images du déploiement réussi d'avant (pour revenir)
ANCIENNES_PRECEDENTES=""
COPIE_REUSSIE=.copie-r2-reussie    # date de la dernière copie hors du serveur
BACKUP_DIR=${BACKUP_DIR:-/var/backups/tontapp}
KEEP_DAYS=${KEEP_DAYS:-14}
VARS_IMAGES=(TONTAPP_API_IMAGE TONTAPP_DASHBOARD_IMAGE)
CLES_R2=(R2_COMPTE R2_ESPACE R2_CLE_ID R2_CLE_SECRETE)   # toutes ou aucune
CLES_OBLIGATOIRES=(POSTGRES_PASSWORD REDIS_PASSWORD JWT_SECRET_KEY)   # lettres et chiffres seulement
FICHIERS_DEPLOYES=(docker-compose.yml prod.sh tontapp-backup.service tontapp-backup.timer)
EPINGLEE='^ghcr\.io/[a-z0-9._/-]+(:[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$'

# Valeur d'une clé d'un fichier .env ($2, .env par défaut).
env_get() {
  sed -nE "s/^[[:space:]]*(export[[:space:]]+)?$1=//p" "${2:-.env}" | head -n1
}

# Remplace (ou ajoute) CLE=valeur dans .env. La valeur ne passe ni en argument ni à l'écran.
env_set() {
  local tmp
  tmp=$(mktemp .env.XXXXXX)
  CLE="$1" VAL="$2" awk 'BEGIN { c = ENVIRON["CLE"]; v = ENVIRON["VAL"]; fait = 0 }
    $0 ~ "^[ \t]*(export[ \t]+)?" c "=" { if (!fait) print c "=" v; fait = 1; next }
    { print }
    END { if (!fait) print c "=" v }' .env > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" .env
}

# Connexion au registre propre à tontApp : celle de l'hôte (~/.docker) n'est jamais touchée.
TONTAPP_DOCKER_CONFIG="$PWD/.docker"
[ -f "$TONTAPP_DOCKER_CONFIG/config.json" ] && export DOCKER_CONFIG="$TONTAPP_DOCKER_CONFIG"

# Compose : le fichier de ~/tontapp, ou celui de .arrivee/ pendant son contrôle.
COMPOSE=docker-compose.yml
dc() {
  docker compose -p "$PROJET" --project-directory . --env-file .env -f "$COMPOSE" "$@"
}

controler_env() {  # la clé est nommée, jamais la valeur
  local cle manquantes=() jwt
  for cle in "${CLES_OBLIGATOIRES[@]}"; do
    [ -n "$(env_get "$cle")" ] || manquantes+=("$cle")
  done
  [ ${#manquantes[@]} -eq 0 ] || erreur ".env incomplet, clé(s) vide(s) ou absente(s) : ${manquantes[*]}. Rien n'a été modifié."
  # Ils entrent dans des chaînes de connexion (« ; », « , », « = »… les casseraient).
  for cle in "${CLES_OBLIGATOIRES[@]}"; do
    [[ "$(env_get "$cle")" =~ ^[A-Za-z0-9]+$ ]] \
      || erreur "$cle ne doit contenir que des lettres et des chiffres (openssl rand -hex 32). Rien n'a été modifié."
  done
  jwt=$(env_get JWT_SECRET_KEY)
  [ ${#jwt} -ge 32 ] || erreur "JWT_SECRET_KEY trop courte (32 caractères au moins). Rien n'a été modifié."
}

lire_images() {  # $1 = fichier CLE=référence ; exporte les références après contrôle
  local fichier=$1 var ref
  [ -f "$fichier" ] || erreur "fichier d'images introuvable : $fichier"
  for var in "${VARS_IMAGES[@]}"; do
    ref=$(env_get "$var" "$fichier")
    [ -n "$ref" ] || erreur "$var absente de $fichier"
    [[ "$ref" =~ $EPINGLEE ]] || erreur "$var n'est pas une image ghcr.io épinglée (…@sha256:…) dans $fichier : $ref"
    export "$var=$ref"   # l'environnement prime sur .env pour compose : config et pull voient ces images
  done
}

connexion_registre() {  # GHCR_USER / GHCR_TOKEN (environnement, fournis par le workflow)
  if [ -z "${GHCR_USER:-}" ] || [ -z "${GHCR_TOKEN:-}" ]; then
    echo "→ Registre : GHCR_USER / GHCR_TOKEN absents, connexion existante de $TONTAPP_DOCKER_CONFIG utilisée (si présente)."
    return 0
  fi
  mkdir -p "$TONTAPP_DOCKER_CONFIG"; chmod 700 "$TONTAPP_DOCKER_CONFIG"
  if [ -d "$HOME/.docker/cli-plugins" ] && [ ! -e "$TONTAPP_DOCKER_CONFIG/cli-plugins" ]; then
    ln -s "$HOME/.docker/cli-plugins" "$TONTAPP_DOCKER_CONFIG/cli-plugins"   # greffon compose
  fi
  export DOCKER_CONFIG="$TONTAPP_DOCKER_CONFIG"
  echo "→ Registre : connexion à ghcr.io ($GHCR_USER)"
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null \
    || erreur "connexion à ghcr.io refusée (jeton du workflow expiré ?). Rien n'a été modifié."
}

deconnexion_registre() {  # le jeton du workflow ne vit que le temps du travail : ne pas le garder
  [ "${DOCKER_CONFIG:-}" = "$TONTAPP_DOCKER_CONFIG" ] || return 0
  docker logout ghcr.io >/dev/null 2>&1 || true
}

# Adresse du Traefik de l'hôte sur son réseau : seul expéditeur dont l'API croit X-Forwarded-For.
# Relue à chaque déploiement et à chaque « up » (elle change si Traefik est recréé).
proxy_de_confiance() {
  local conteneur reseau ip
  conteneur=$(env_get TRAEFIK_CONTENEUR); conteneur=${conteneur:-traefik-traefik-1}
  reseau=$(env_get TRAEFIK_NETWORK); reseau=${reseau:-traefik-public}
  ip=$(docker inspect -f "{{with index .NetworkSettings.Networks \"$reseau\"}}{{.IPAddress}}{{end}}" "$conteneur" 2>/dev/null || true)
  [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] \
    || erreur "adresse du conteneur Traefik « $conteneur » sur le réseau « $reseau » introuvable (TRAEFIK_CONTENEUR dans .env). Rien n'a été modifié."
  export TONTAPP_PROXY_DE_CONFIANCE="$ip/32"
}

controler_reseau() {
  local reseau
  reseau=$(env_get TRAEFIK_NETWORK); reseau=${reseau:-traefik-public}
  docker network inspect "$reseau" >/dev/null 2>&1 \
    || erreur "réseau Docker « $reseau » du Traefik de l'hôte introuvable. Rien n'a été modifié."
}

controles() {  # $1 = fichier d'images ; rien n'est modifié si l'un d'eux échoue
  echo "→ Contrôles"
  controler_env
  lire_images "$1"
  controler_reseau
  proxy_de_confiance
  dc config -q || erreur "configuration compose invalide. Rien n'a été modifié."
}

telecharger() {  # toutes les images avant de toucher aux services en place
  echo "→ Téléchargement des images"
  dc pull --quiet || erreur "téléchargement impossible (registre injoignable, image introuvable ou jeton invalide). Les services en place n'ont pas été modifiés."
}

images_locales() {  # les images exportées sont-elles toutes présentes sur le serveur ?
  local var
  for var in "${VARS_IMAGES[@]}"; do
    docker image inspect "${!var}" >/dev/null 2>&1 \
      || erreur "image ${!var%%@*} absente du serveur : retour arrière impossible sans registre. Redéployer cette version (DEPLOIEMENT.md §5)."
  done
}

installer_fichiers() {  # fichiers contrôlés de .arrivee/ → ~/tontapp (remplacement atomique)
  local f
  [ "$COMPOSE" = "$ARRIVEE/docker-compose.yml" ] || return 0
  echo "→ Installation des nouveaux fichiers (compose, prod.sh, unités de sauvegarde)"
  for f in "${FICHIERS_DEPLOYES[@]}"; do
    [ -f "$ARRIVEE/$f" ] || continue
    cp -p "$ARRIVEE/$f" ".$f.nouveau"
    mv ".$f.nouveau" "$f"      # rename : le prod.sh en cours d'exécution garde son ancien contenu
  done
  chmod 755 prod.sh
  rm -rf "$ARRIVEE"
  COMPOSE=docker-compose.yml
}

base_existe() { docker volume inspect "${PROJET}_postgres-data" >/dev/null 2>&1; }

envoyer_r2() {  # $1 = fichier, $2 = nom dans l'espace R2 ; la clé passe par l'entrée standard, jamais en argument
  printf 'user = "%s:%s"\n' "$(env_get R2_CLE_ID)" "$(env_get R2_CLE_SECRETE)" \
    | curl --config - --aws-sigv4 'aws:amz:auto:s3' --fail-with-body --silent --show-error \
        --connect-timeout 10 --max-time 45 --retry 1 --upload-file "$1" \
        "https://$(env_get R2_COMPTE).r2.cloudflarestorage.com/$(env_get R2_ESPACE)/$2" >&2   # la réponse d'un refus dit pourquoi
}

# Copie de la sauvegarde hors du serveur ($1 = base, $2 = .env). Code 1 si elle est configurée mais échoue.
copier_hors_serveur() {
  local cle vides=() fichier rate=""
  for cle in "${CLES_R2[@]}"; do [ -n "$(env_get "$cle")" ] || vides+=("$cle"); done
  if [ ${#vides[@]} -eq ${#CLES_R2[@]} ]; then
    echo "  copie hors du serveur : non configurée (clés R2_* de .env, DEPLOIEMENT.md §1.7)"
    return 0
  fi
  if [ ${#vides[@]} -gt 0 ]; then
    echo "ATTENTION : copie hors du serveur impossible, clé(s) vide(s) dans .env : ${vides[*]}" >&2
    return 1
  fi
  for cle in "${CLES_R2[@]}"; do
    if [[ ! "$(env_get "$cle")" =~ ^[A-Za-z0-9-]+$ ]]; then
      echo "ATTENTION : copie hors du serveur impossible, $cle : lettres, chiffres et tirets seulement (ni guillemet ni espace)." >&2
      return 1
    fi
  done
  for fichier in "$1" "$2"; do   # les deux sont tentés, même si le premier échoue
    if ! envoyer_r2 "$fichier" "$(basename "$fichier")"; then
      echo "ATTENTION : copie hors du serveur échouée pour $fichier (la sauvegarde locale est bonne)." >&2
      rate=1
    fi
  done
  [ -z "$rate" ] || return 1
  date '+%Y-%m-%d %H:%M:%S' > "$COPIE_REUSSIE"
  echo "  copie hors du serveur : faite"
}

sauvegarder() {  # pg_dump compressé, écrit à côté puis renommé : jamais de fichier tronqué
  local dest partiel copie_env
  mkdir -p "$BACKUP_DIR" || erreur "dossier de sauvegarde $BACKUP_DIR impossible à créer (DEPLOIEMENT.md §1.5)."
  dest="$BACKUP_DIR/tontapp-$(date +%Y-%m-%d_%H%M%S).sql.gz"
  partiel="$dest.partiel"
  echo "→ Sauvegarde de la base : $dest"
  # shellcheck disable=SC2016  # variables du conteneur, développées par son shell
  if ! dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' | gzip > "$partiel"; then
    rm -f "$partiel"
    erreur "sauvegarde de la base impossible"
  fi
  mv "$partiel" "$dest"
  copie_env="$BACKUP_DIR/env-$(date +%Y-%m-%d).sauvegarde"
  cp .env "$copie_env"   # secrets : sans eux, rien ne se restaure
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'tontapp-*.sql.gz' -o -name 'env-*.sauvegarde' \) \
    -mtime +"$KEEP_DAYS" -delete
  du -h "$dest" | cut -f1 | sed 's/^/  taille : /'
  COPIE_KO=""
  copier_hors_serveur "$dest" "$copie_env" || COPIE_KO=1   # signalé ; un déploiement continue
}

sauvegarder_avant() {  # sauvegarde, sauf première installation (pas encore de base)
  if ! base_existe; then
    echo "→ Sauvegarde : première installation (aucune base), rien à sauvegarder."
    return 0
  fi
  [ -n "$(dc ps -q postgres 2>/dev/null)" ] \
    || erreur "la base existe mais PostgreSQL est arrêté : sauvegarde impossible. Le relancer (./prod.sh up), puis redéployer."
  sauvegarder
}

compose_identique() {  # le fichier compose déposé est-il celui en place ?
  [ "$COMPOSE" = docker-compose.yml ] || cmp -s "$COMPOSE" docker-compose.yml
}

nettoyer_images() {  # garde les images en service et celles de .images-precedentes ; supprime les autres
  local var ref depot garder=() ligne
  for var in "${VARS_IMAGES[@]}"; do
    garder+=("$(env_get "$var")")
    [ -f "$PRECEDENTES" ] && garder+=("$(env_get "$var" "$PRECEDENTES")")
  done
  echo "→ Nettoyage des anciennes images tontApp"
  for var in "${VARS_IMAGES[@]}"; do
    ref=$(env_get "$var"); depot=${ref%%@*}; depot=${depot%:*}
    [ -n "$depot" ] || continue
    while read -r ligne; do
      # shellcheck disable=SC2015  # voulu : ligne vide ou sans empreinte → suivante
      [ -n "$ligne" ] && [ "${ligne##*@}" != "<none>" ] || continue
      if ! grep -q "@${ligne##*@}\$" <<<"$(printf '%s\n' "${garder[@]}")"; then
        if docker image rm "$ligne" >/dev/null 2>&1; then echo "  supprimée : $ligne"; fi
      fi
    done < <(docker image ls --digests --format '{{.Repository}}@{{.Digest}}' "$depot" 2>/dev/null || true)
  done
}

sante() {  # services sains (healthchecks), puis l'API et le tableau de bord répondent
  echo "→ Démarrage et santé des services"
  dc up -d --wait --wait-timeout 300 --remove-orphans || return 1
  dc exec -T api curl -fsS -o /dev/null http://127.0.0.1:8080/health || return 1
  echo "  services sains"
}

images_courantes() {  # images de .env, au format du fichier d'images
  local var
  for var in "${VARS_IMAGES[@]}"; do echo "$var=$(env_get "$var")"; done
}

identiques() {  # images demandées = images de .env ?
  local var
  for var in "${VARS_IMAGES[@]}"; do
    [ "$(env_get "$var")" = "${!var}" ] || return 1
  done
}

appliquer_images() {  # écrit dans .env les images exportées et l'adresse du Traefik
  local var
  for var in "${VARS_IMAGES[@]}"; do env_set "$var" "${!var}"; done
  env_set TONTAPP_PROXY_DE_CONFIANCE "$TONTAPP_PROXY_DE_CONFIANCE"
}

toutes_epinglees() {  # $1 = contenu CLE=référence : toutes les images épinglées ?
  local var ref
  for var in "${VARS_IMAGES[@]}"; do
    ref=$(sed -n "s/^$var=//p" <<<"$1" | head -n1)
    [[ "$ref" =~ $EPINGLEE ]] || return 1
  done
}

retour_automatique() {
  echo "ERREUR : la nouvelle version n'est pas saine (./prod.sh logs api)." >&2
  if [ ! -f "$PRECEDENTES" ]; then
    echo "Aucune version précédente : rien à rétablir. Corriger, puis redéployer." >&2
    exit 1
  fi
  echo "→ Retour automatique aux images précédentes" >&2
  lire_images "$PRECEDENTES"
  appliquer_images
  if sante; then
    date -Is > "$REUSSI"
    # La version rétablie est de nouveau en service : « revenir » vise celle d'avant elle.
    if [ -n "$ANCIENNES_PRECEDENTES" ]; then printf '%s\n' "$ANCIENNES_PRECEDENTES" > "$PRECEDENTES"; else rm -f "$PRECEDENTES"; fi
    echo "Images précédentes rétablies. La base a été sauvegardée avant le déploiement dans $BACKUP_DIR" >&2
    echo "(si la nouvelle version l'a migrée, voir DEPLOIEMENT.md §6 « Restaurer »)." >&2
  else
    echo "ERREUR : les images précédentes ne sont pas saines non plus. Voir ./prod.sh logs, puis ./prod.sh revenir ou DEPLOIEMENT.md §5-6." >&2
  fi
  exit 1
}

deployer() {  # $1 = fichier des images épinglées (écrit par GitHub Actions)
  local fichier=${1:-} courantes domaine
  [ -n "$fichier" ] || erreur "usage : ./prod.sh deployer <fichier-images>"
  case "$fichier" in /*) ;; *) fichier="$APPEL/$fichier" ;; esac
  if [ -n "$DEPUIS_ARRIVEE" ]; then
    [ -f "$ARRIVEE/docker-compose.yml" ] || erreur "$ARRIVEE/docker-compose.yml absent : dépôt du workflow incomplet. Rien n'a été modifié."
    COMPOSE="$ARRIVEE/docker-compose.yml"
  elif [ -d "$ARRIVEE" ]; then
    echo "→ $ARRIVEE/ ignoré (lancement manuel) : fichiers en place utilisés."
  fi
  controles "$fichier"

  if [ -f "$REUSSI" ] && identiques; then
    echo "→ Images inchangées depuis le dernier déploiement réussi."
    if compose_identique && [ "$(env_get TONTAPP_PROXY_DE_CONFIANCE)" = "$TONTAPP_PROXY_DE_CONFIANCE" ]; then
      installer_fichiers
      dc exec -T api curl -fsS -o /dev/null http://127.0.0.1:8080/health \
        || erreur "l'API ne répond pas : ./prod.sh logs api, puis ./prod.sh up."
      echo "Rien à déployer : services en place."
      return 0
    fi
    echo "→ Configuration changée : sauvegarde, puis mise à jour des services."
    sauvegarder_avant
    installer_fichiers
    appliquer_images
    sante || erreur "services non sains après la mise à jour de la configuration (./prod.sh logs)."
    date -Is > "$REUSSI"
    echo "Configuration appliquée."
    return 0
  fi

  connexion_registre
  telecharger
  deconnexion_registre
  sauvegarder_avant      # avant toute modification : en cas d'échec, fichiers et services restent en place
  installer_fichiers
  # Images en service et saines : celles vers lesquelles revenir (seulement si toutes épinglées).
  courantes=$(images_courantes)
  ANCIENNES_PRECEDENTES=$(cat "$PRECEDENTES" 2>/dev/null || true)
  if [ -f "$REUSSI" ] && toutes_epinglees "$courantes"; then
    printf '%s\n' "$courantes" > "$PRECEDENTES"
  fi
  rm -f "$REUSSI"
  appliquer_images
  sante || retour_automatique
  date -Is > "$REUSSI"
  nettoyer_images
  domaine=$(env_get TONTAPP_DOMAINE)
  echo "Déploiement terminé : https://${domaine:-cotisations.taps.cm}"
}

revenir() {  # échange les images de .env et celles du déploiement précédent, sans registre
  local actuelles
  [ -f "$PRECEDENTES" ] || erreur "aucun déploiement précédent connu ($PRECEDENTES absent)."
  actuelles=$(images_courantes)
  controler_env
  lire_images "$PRECEDENTES"
  images_locales
  proxy_de_confiance
  sauvegarder_avant
  if toutes_epinglees "$actuelles"; then
    printf '%s\n' "$actuelles" > "$PRECEDENTES"   # relancer « revenir » rétablit la version quittée
  fi
  rm -f "$REUSSI"
  appliquer_images
  sante || erreur "images rétablies mais non saines : ./prod.sh logs api (DEPLOIEMENT.md §5-6)."
  date -Is > "$REUSSI"
  echo "Retour arrière terminé."
}

status() {
  dc ps --format 'table {{.Service}}\t{{.Status}}'
  echo
  images_courantes
  if [ -f "$REUSSI" ]; then echo "Dernier déploiement réussi : $(cat "$REUSSI")"; else echo "Dernier déploiement : NON TERMINÉ"; fi
  if [ -d "$BACKUP_DIR" ]; then
    echo "Dernière sauvegarde : $(find "$BACKUP_DIR" -maxdepth 1 -name 'tontapp-*.sql.gz' | sort | tail -n1)"
  fi
  echo "Dernière copie hors du serveur : $(cat "$COPIE_REUSSIE" 2>/dev/null || echo aucune)"
}

case "${1:-}" in
  deployer) deployer "${2:-}" ;;
  revenir)  revenir ;;
  up)       controler_env; proxy_de_confiance
            env_set TONTAPP_PROXY_DE_CONFIANCE "$TONTAPP_PROXY_DE_CONFIANCE"
            dc up -d --wait --remove-orphans ;;
  status)   status ;;
  logs)     shift; dc logs -f --tail 200 "$@" ;;
  backup)   sauvegarder; [ -z "$COPIE_KO" ] || exit 1 ;;   # échec visible dans systemd
  *)        sed -n '2,17p' "$0"; exit 1 ;;
esac
