#!/usr/bin/env bash
# Tests de deploiement/prod.sh sans serveur ni Docker : un faux « docker » (dans le PATH) simule
# le registre, les volumes, compose et la santé, et note chaque appel. Usage : scripts/test-prod-sh.sh
# Les conditions passées à « verifier » sont du texte évalué plus tard : guillemets simples voulus.
# shellcheck disable=SC2016,SC2034
set -uo pipefail
RACINE=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
trap '[ -n "${GARDER:-}" ] || rm -rf "$TMP"' EXIT

ECHECS=0
ok()  { echo "  ok   $*"; }
ko()  { echo "  ÉCHEC $*"; ECHECS=$((ECHECS + 1)); }
verifier() { if eval "$2"; then ok "$1"; else ko "$1"; fi; }   # $2 : condition (texte évalué)

# ── Faux docker ──────────────────────────────────────────────────────────────
# État dans $ETAT : base (volume PostgreSQL), images (références locales), en-service (image api).
# Pannes : FAUX_KO (motif d'image api non saine), FAUX_SAUVEGARDE_KO, FAUX_PULL_KO.
mkdir -p "$TMP/bin"
cat > "$TMP/bin/docker" <<'FAUX'
#!/usr/bin/env bash
echo "docker $*" >> "$ETAT/appels"
env_api() { [ -n "${TONTAPP_API_IMAGE:-}" ] && { echo "$TONTAPP_API_IMAGE"; return; }
            sed -n 's/^TONTAPP_API_IMAGE=//p' .env | head -n1; }
case "$1" in
  network) exit 0 ;;
  inspect) echo "172.20.0.2"; exit 0 ;;
  login) cat >/dev/null; exit 0 ;;
  logout) exit 0 ;;
  volume) [ -f "$ETAT/base" ]; exit $? ;;
  image)
    case "$2" in
      inspect) grep -qxF "$3" "$ETAT/images" 2>/dev/null; exit $? ;;
      ls) depot=${!#}; while read -r r; do [ "${r%%[:@]*}" = "$depot" ] && echo "$depot@${r##*@}"; done < "$ETAT/images"; exit 0 ;;
      rm) d=${3##*@}; grep -v "@$d\$" "$ETAT/images" > "$ETAT/images.t"; mv "$ETAT/images.t" "$ETAT/images"; exit 0 ;;
    esac ;;
  compose)
    shift
    while [ $# -gt 0 ]; do case "$1" in -p|--project-directory|--env-file|-f) shift 2 ;; *) break ;; esac; done
    sous=$1; shift
    case "$sous" in
      config) exit 0 ;;
      pull) [ -z "${FAUX_PULL_KO:-}" ] || exit 1
            for v in TONTAPP_API_IMAGE TONTAPP_DASHBOARD_IMAGE; do echo "${!v}" >> "$ETAT/images"; done; exit 0 ;;
      ps) [ -f "$ETAT/base" ] && echo "id-postgres"; exit 0 ;;
      exec)
        [ "$1" = -T ] && shift
        if [ "$1" = postgres ]; then [ -z "${FAUX_SAUVEGARDE_KO:-}" ] || exit 1; echo "-- dump"; exit 0; fi
        api=$(cat "$ETAT/en-service" 2>/dev/null); [[ -n "${FAUX_KO:-}" && "$api" == *"$FAUX_KO"* ]] && exit 1; exit 0 ;;
      up) api=$(env_api); echo "$api" > "$ETAT/en-service"; touch "$ETAT/base"
          [[ -n "${FAUX_KO:-}" && "$api" == *"$FAUX_KO"* ]] && exit 1; exit 0 ;;
    esac ;;
esac
exit 0
FAUX
cat > "$TMP/bin/curl" <<'FAUX'
#!/usr/bin/env bash
# Faux curl : note les arguments et l'entrée standard (la clé) séparément.
echo "curl $*" >> "$ETAT/appels"; cat >> "$ETAT/curl-entree"
[[ -n "${FAUX_R2_KO:-}" && "$*" == *"$FAUX_R2_KO"* ]] && exit 22
exit 0
FAUX
chmod +x "$TMP/bin/docker" "$TMP/bin/curl"
export PATH="$TMP/bin:$PATH" ETAT="$TMP/etat" BACKUP_DIR="$TMP/sauvegardes"
unset GHCR_USER GHCR_TOKEN TONTAPP_API_IMAGE TONTAPP_DASHBOARD_IMAGE TONTAPP_PROXY_DE_CONFIANCE

SRV="$TMP/srv/tontapp"
img() { printf 'ghcr.io/pronto625/tontapp/%s:%s@sha256:%064d' "$1" "$2" "$3"; }
V1=$(img api v1 1);  D1=$(img dashboard v1 11)
V2=$(img api v2 2);  V3KO=$(img api v3ko 3); V4=$(img api v4 4)

reinitialiser() {
  rm -rf "${TMP:?}/srv" "${ETAT:?}" "${BACKUP_DIR:?}"; mkdir -p "$SRV" "$ETAT"; : > "$ETAT/images"; : > "$ETAT/appels"
  sed -e 's/^POSTGRES_PASSWORD=$/POSTGRES_PASSWORD=essai0123/' -e 's/^REDIS_PASSWORD=$/REDIS_PASSWORD=essairedis/' \
      -e 's/^JWT_SECRET_KEY=$/JWT_SECRET_KEY=0123456789abcdef0123456789abcdef/' \
      "$RACINE/deploiement/env.exemple" > "$SRV/.env"
  chmod 600 "$SRV/.env"
}
deposer() {  # $1 = image api, $2 = image dashboard ; fichiers déposés par le workflow
  mkdir -p "$SRV/.arrivee"
  cp "$RACINE/deploiement/docker-compose.prod.yml" "$SRV/.arrivee/docker-compose.yml"
  cp "$RACINE/deploiement/prod.sh" "$RACINE/deploiement/tontapp-backup.service" "$RACINE/deploiement/tontapp-backup.timer" "$SRV/.arrivee/"
  printf 'TONTAPP_API_IMAGE=%s\nTONTAPP_DASHBOARD_IMAGE=%s\n' "$1" "${2:-$D1}" > "$SRV/.arrivee/images-deploiement.env"
}
deployer() { deposer "$@"; : > "$ETAT/appels"; (cd "$SRV" && bash .arrivee/prod.sh deployer .arrivee/images-deploiement.env) > "$TMP/sortie" 2>&1; }
revenir()  { : > "$ETAT/appels"; (cd "$SRV" && ./prod.sh revenir) > "$TMP/sortie" 2>&1; }
cle()      { sed -n "s/^$1=//p" "${2:-$SRV/.env}" | head -n1; }
appel()    { grep -q -- "$1" "$ETAT/appels"; }
pas_appel() { ! appel "$1"; }

echo "▶ Déploiement réussi (premier, puis nouvelle version)"
reinitialiser
deployer "$V1"; rc=$?
verifier "premier déploiement : code 0" '[ "$rc" -eq 0 ]'
verifier "images écrites dans .env" '[ "$(cle TONTAPP_API_IMAGE)" = "$V1" ]'
verifier "adresse du Traefik écrite" '[ "$(cle TONTAPP_PROXY_DE_CONFIANCE)" = "172.20.0.2/32" ]'
verifier "fichiers installés, .arrivee/ effacé" '[ -f "$SRV/docker-compose.yml" ] && [ ! -d "$SRV/.arrivee" ] && [ -x "$SRV/prod.sh" ]'
verifier "marque de réussite" '[ -f "$SRV/.deploiement-reussi" ]'
verifier "première installation : pas de sauvegarde" 'pas_appel "exec -T postgres"'
deployer "$V2"; rc=$?
verifier "deuxième déploiement : code 0" '[ "$rc" -eq 0 ]'
verifier "base sauvegardée" '[ -n "$(find "$BACKUP_DIR" -name '\''tontapp-*.sql.gz'\'')" ]'
verifier ".images-precedentes = v1" '[ "$(cle TONTAPP_API_IMAGE "$SRV/.images-precedentes")" = "$V1" ]'
verifier ".env = v2" '[ "$(cle TONTAPP_API_IMAGE)" = "$V2" ]'

echo "▶ env_set garde les autres clés"
verifier "secrets intacts" '[ "$(cle POSTGRES_PASSWORD)" = essai0123 ] && [ "$(cle JWT_SECRET_KEY)" = 0123456789abcdef0123456789abcdef ]'
verifier "commentaires intacts" 'grep -q '\''^# ── Base PostgreSQL'\'' "$SRV/.env"'
verifier "une seule ligne par clé" '[ "$(grep -c '\''^TONTAPP_API_IMAGE='\'' "$SRV/.env")" -eq 1 ]'
verifier ".env en 600" '[ "$(stat -c %a "$SRV/.env")" = 600 ]'

echo "▶ Santé KO : retour automatique"
export FAUX_KO=v3ko
deployer "$V3KO"; rc=$?
verifier "code non nul" '[ "$rc" -ne 0 ]'
verifier ".env revenu à v2" '[ "$(cle TONTAPP_API_IMAGE)" = "$V2" ]'
verifier "en service : v2" '[ "$(cat "$ETAT/en-service")" = "$V2" ]'
verifier ".images-precedentes revenu à v1" '[ "$(cle TONTAPP_API_IMAGE "$SRV/.images-precedentes")" = "$V1" ]'
verifier "message de retour" 'grep -q "Images précédentes rétablies" "$TMP/sortie"'

echo "▶ Images inchangées : ni téléchargement, ni sauvegarde, ni redémarrage"
deployer "$V2"; rc=$?
verifier "code 0" '[ "$rc" -eq 0 ]'
verifier "pas de pull" 'pas_appel "compose.* pull"'
verifier "pas de sauvegarde" 'pas_appel "exec -T postgres"'
verifier "pas de up" 'pas_appel "compose.* up"'
verifier "pas de connexion au registre" 'pas_appel "docker login"'

echo "▶ Images inchangées, compose changé : sauvegarde, puis up"
echo "# ancienne version" >> "$SRV/docker-compose.yml"
deployer "$V2"; rc=$?
verifier "code 0" '[ "$rc" -eq 0 ]'
verifier "pas de pull" 'pas_appel "compose.* pull"'
verifier "sauvegarde avant up" '[ "$(grep -n "exec -T postgres" "$ETAT/appels" | cut -d: -f1)" -lt "$(grep -n "compose.* up" "$ETAT/appels" | head -n1 | cut -d: -f1)" ]'
verifier "nouveau compose installé" 'cmp -s "$SRV/docker-compose.yml" "$RACINE/deploiement/docker-compose.prod.yml"'

echo "▶ revenir deux fois : échange, sans registre"
revenir; rc=$?
verifier "premier revenir : code 0" '[ "$rc" -eq 0 ]'
verifier ".env = v1, précédentes = v2" '[ "$(cle TONTAPP_API_IMAGE)" = "$V1" ] && [ "$(cle TONTAPP_API_IMAGE "$SRV/.images-precedentes")" = "$V2" ]'
verifier "ni pull ni login" 'pas_appel "pull" && pas_appel "login"'
revenir; rc=$?
verifier "second revenir : code 0, .env = v2, précédentes = v1" \
  '[ "$rc" -eq 0 ] && [ "$(cle TONTAPP_API_IMAGE)" = "$V2" ] && [ "$(cle TONTAPP_API_IMAGE "$SRV/.images-precedentes")" = "$V1" ]'

echo "▶ Nettoyage des images"
deployer "$V4"; rc=$?
verifier "déploiement v4 : code 0" '[ "$rc" -eq 0 ]'
verifier "v1 supprimée (ni en service ni précédente)" '! grep -q "@sha256:$(printf '\''%064d'\'' 1)\$" "$ETAT/images"'
verifier "v2 (précédente) et v4 gardées" 'grep -q "$(printf '\''%064d'\'' 2)" "$ETAT/images" && grep -q "$(printf '\''%064d'\'' 4)" "$ETAT/images"'

echo "▶ Référence refusée avant toute modification"
for mauvaise in "ghcr.io/pronto625/tontapp/api:v5" "docker.io/autre/api:v5@sha256:$(printf '%064d' 5)"; do
  cp "$SRV/.env" "$TMP/env.avant"; cp "$SRV/docker-compose.yml" "$TMP/compose.avant"
  deployer "$mauvaise"; rc=$?
  verifier "refus de $mauvaise" '[ "$rc" -ne 0 ]'
  verifier "  .env et fichiers inchangés" 'cmp -s "$SRV/.env" "$TMP/env.avant" && cmp -s "$SRV/docker-compose.yml" "$TMP/compose.avant"'
  verifier "  ni pull ni up" 'pas_appel "pull" && pas_appel "compose.* up"'
done
deployer "$V4" "ghcr.io/pronto625/tontapp/dashboard:latest"; rc=$?
verifier "dashboard non épinglé refusé" '[ "$rc" -ne 0 ]'

echo "▶ Secrets : lettres et chiffres seulement"
cp "$SRV/.env" "$TMP/env.bon"
sed -i 's/^REDIS_PASSWORD=.*/REDIS_PASSWORD=abc;def,ghi=/' "$SRV/.env"
deployer "$V2"; rc=$?
verifier "REDIS_PASSWORD avec « ; , = » refusé" '[ "$rc" -ne 0 ] && grep -q "REDIS_PASSWORD ne doit contenir" "$TMP/sortie"'
cp "$TMP/env.bon" "$SRV/.env"

echo "▶ Échec de la sauvegarde : rien n'est installé ni changé"
echo "# compose en place" >> "$SRV/docker-compose.yml"
cp "$SRV/docker-compose.yml" "$TMP/compose.avant"; cp "$SRV/.env" "$TMP/env.avant"
FAUX_SAUVEGARDE_KO=1 deployer "$V2"; rc=$?
verifier "code non nul" '[ "$rc" -ne 0 ]'
verifier "compose en place inchangé" 'cmp -s "$SRV/docker-compose.yml" "$TMP/compose.avant"'
verifier ".env inchangé" 'cmp -s "$SRV/.env" "$TMP/env.avant"'
verifier ".arrivee/ conservé" '[ -f "$SRV/.arrivee/docker-compose.yml" ]'
verifier "pas de up" 'pas_appel "compose.* up"'

echo "▶ Lancement manuel : un .arrivee/ resté là est ignoré"
: > "$ETAT/appels"
(cd "$SRV" && ./prod.sh deployer .arrivee/images-deploiement.env) > "$TMP/sortie" 2>&1
verifier "message « ignoré »" 'grep -q "ignoré (lancement manuel)" "$TMP/sortie"'
verifier "compose de .arrivee/ non utilisé" 'pas_appel "\.arrivee/docker-compose.yml"'

echo "▶ Copie hors du serveur (R2)"
reinitialiser; deployer "$V1"
sauver() { : > "$ETAT/appels"; : > "$ETAT/curl-entree"; (cd "$SRV" && ./prod.sh backup) > "$TMP/sortie" 2>&1; }
sauver; rc=$?
verifier "non configurée : code 0, aucun envoi" '[ "$rc" -eq 0 ] && pas_appel "^curl" && grep -q "non configurée" "$TMP/sortie"'
sed -i -e 's/^R2_COMPTE=$/R2_COMPTE=compte1/' -e 's/^R2_ESPACE=$/R2_ESPACE=espace1/' -e 's/^R2_CLE_ID=$/R2_CLE_ID=id1/' "$SRV/.env"
sauver; rc=$?
verifier "clé manquante : nommée, code non nul, aucun envoi" '[ "$rc" -ne 0 ] && grep -q "R2_CLE_SECRETE" "$TMP/sortie" && pas_appel "^curl"'
sed -i 's/^R2_CLE_SECRETE=$/R2_CLE_SECRETE=secret1/' "$SRV/.env"
sauver; rc=$?
verifier "base et .env envoyés" '[ "$rc" -eq 0 ] && appel "https://compte1.r2.cloudflarestorage.com/espace1/tontapp-.*sql.gz" && appel "/espace1/env-.*sauvegarde"'
verifier "clé par l'entrée standard, jamais en argument ni à l'écran" 'grep -q "id1:secret1" "$ETAT/curl-entree" && pas_appel secret1 && ! grep -q secret1 "$TMP/sortie"'
verifier "requête signée, refus détecté, durée bornée" 'appel "--aws-sigv4" && appel "--fail-with-body" && appel "--max-time 45"'
verifier "date de la copie dans status" '(cd "$SRV" && ./prod.sh status) | grep -q "hors du serveur : 20"'
sed -i 's/^R2_ESPACE=.*/R2_ESPACE="espace1"/' "$SRV/.env"; sauver; rc=$?
verifier "valeur entre guillemets : clé nommée, aucun envoi" '[ "$rc" -ne 0 ] && grep -q "R2_ESPACE" "$TMP/sortie" && pas_appel "^curl"'
sed -i 's/^R2_ESPACE=.*/R2_ESPACE=espace1/' "$SRV/.env"
rm -f "$BACKUP_DIR"/*; FAUX_R2_KO=sql.gz sauver; rc=$?
verifier "base refusée : .env envoyé quand même" '[ "$rc" -ne 0 ] && appel "/espace1/env-"'
rm -f "$BACKUP_DIR"/*; FAUX_R2_KO=r2 sauver; rc=$?
verifier "envoi raté : code non nul, sauvegarde locale gardée" '[ "$rc" -ne 0 ] && grep -q "échouée" "$TMP/sortie" && [ -n "$(find "$BACKUP_DIR" -name '\''tontapp-*.sql.gz'\'')" ]'
FAUX_R2_KO=r2 deployer "$V2"; rc=$?
verifier "envoi raté pendant un déploiement : averti, déployé" '[ "$rc" -eq 0 ] && grep -q "échouée" "$TMP/sortie" && [ "$(cle TONTAPP_API_IMAGE)" = "$V2" ]'
FAUX_R2_KO=r2 revenir; rc=$?
verifier "envoi raté pendant un retour : retour fait" '[ "$rc" -eq 0 ] && [ "$(cle TONTAPP_API_IMAGE)" = "$V1" ]'

echo "▶ .env absent"
rm -f "$SRV/.env"; deployer "$V2"; rc=$?
verifier "arrêt avant tout changement" '[ "$rc" -ne 0 ] && grep -q ".env absent" "$TMP/sortie" && [ ! -s "$ETAT/appels" ]'

echo
if [ "$ECHECS" -eq 0 ]; then echo "prod.sh : tous les tests passent."; else echo "prod.sh : $ECHECS échec(s)." >&2; exit 1; fi
