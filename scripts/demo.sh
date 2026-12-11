#!/usr/bin/env bash
# Données et utilitaires de démonstration (environnement de dev uniquement).
# Usage :
#   scripts/demo.sh seed               crée les comptes et la tontine de démo
#   DEMO_CLASSEUR=f.xlsx scripts/demo.sh seed
#                                      à la place : l'association du classeur, un compte par membre
#                                      (avec son historique) et le projet collectif importé
#   scripts/demo.sh otp <telephone>    affiche le code OTP en cours (au lieu du SMS)
#   scripts/demo.sh role <tel> <Role>  change le rôle d'un compte (Membre|Gestionnaire|Admin)
# Les comptes sont créés par l'administrateur (POST /admin/utilisateurs), sans OTP. L'administrateur
# +237670000001 est amorcé au démarrage de l'API par la configuration (Amorcage__*, voir scripts/dev.sh).
set -euo pipefail
cd "$(dirname "$0")/.."

API="${API:-http://localhost:5243/api/v1}"
PASSWORD="${DEMO_PASSWORD:-Demo2026!}"
PROVISOIRE="${DEMO_PROVISOIRE:-Provisoire2026!}"   # remplacé aussitôt par $PASSWORD
ADMIN_TEL="${AMORCAGE_ADMIN_TELEPHONE:-+237670000001}"
ADMIN_MDP="${AMORCAGE_ADMIN_MOT_DE_PASSE:-$PASSWORD}"
PG=tontapp-dev-postgres-1
REDIS=tontapp-dev-redis-1

psql_c() { docker exec "$PG" psql -U postgres -d tontinesapp -tAc "$1"; }
otp()    { docker exec "$REDIS" redis-cli GET "otp:$1"; }
json()   { python3 -c "import sys,json; print(json.load(sys.stdin)$1)"; }
post()   { curl -sf -H 'Content-Type: application/json' "$@"; }

# Account created by the admin with a provisional password, then changed to $PASSWORD as its owner would
# at the first login. Idempotent: an existing phone number (409) keeps its password and gets the role.
compte() { # tel nom role
  local tel=$1 nom=$2 role=$3 code
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/admin/utilisateurs" \
    -H 'Content-Type: application/json' -H "Authorization: Bearer $ADMIN" \
    -d "{\"telephone\":\"$tel\",\"nom\":\"$nom\",\"motDePasse\":\"$PROVISOIRE\",\"role\":\"$role\"}")
  case "$code" in
    201)
      local t
      t=$(post -X POST "$API/auth/login" -d "{\"telephone\":\"$tel\",\"motDePasse\":\"$PROVISOIRE\"}" | json '["accessToken"]') \
        || { echo "Compte $tel créé mais connexion avec le mot de passe provisoire impossible" >&2; exit 1; }
      post -X PUT "$API/auth/mot-de-passe" -H "Authorization: Bearer $t" \
        -d "{\"ancien\":\"$PROVISOIRE\",\"nouveau\":\"$PASSWORD\"}" >/dev/null \
        || { echo "Compte $tel créé mais changement du mot de passe provisoire refusé" >&2; exit 1; } ;;
    409) definir_role "$tel" "$role" ;;
    *) echo "Création du compte $tel impossible (HTTP $code)" >&2; exit 1 ;;
  esac
  echo "  $role  $nom  $tel" >&2
}

# Role of an existing account, through the admin endpoint (the id is only read from the dev database).
definir_role() { # tel role
  local id; id=$(psql_c "select id from utilisateurs where telephone='$1'")
  [ -n "$id" ] || { echo "Compte $1 introuvable" >&2; exit 1; }
  post -X PUT "$API/admin/utilisateurs/$id/role" -H "Authorization: Bearer $ADMIN" \
    -d "{\"nouveauRole\":\"$2\"}" >/dev/null || { echo "Rôle $2 non appliqué à $1" >&2; exit 1; }
}

admin_token() { post -X POST "$API/auth/login" -d "{\"telephone\":\"$ADMIN_TEL\",\"motDePasse\":\"$ADMIN_MDP\"}" | json '["accessToken"]'; }

token() { post -X POST "$API/auth/login" -d "{\"telephone\":\"$1\",\"motDePasse\":\"$PASSWORD\"}" | json '["accessToken"]'; }

seed() {
  curl -sf "${API%/api/v1}/health" >/dev/null || { echo "API injoignable : lancez 'make api'"; exit 1; }
  ADMIN=$(admin_token) \
    || { echo "Connexion de l'administrateur $ADMIN_TEL impossible : lancez l'API avec 'make api' (amorçage Amorcage__*)"; exit 1; }
  echo "Comptes (mot de passe : $PASSWORD)" >&2
  echo "  Admin  (amorcé par la configuration)  $ADMIN_TEL" >&2

  # Association from a contributions workbook: one account per member, linked to their history.
  if [ -n "${DEMO_CLASSEUR:-}" ]; then
    compte +237670000002 "Gestionnaire PJLSV" Gestionnaire
    python3 -I scripts/import_classeur.py "$DEMO_CLASSEUR" --membres | while IFS=$'\t' read -r tel nom; do
      compte "$tel" "$nom" Membre
    done
    python3 -I scripts/import_classeur.py "$DEMO_CLASSEUR" --api "$API" --comptes
    return
  fi

  compte +237670000002 "Awa Traore"       Gestionnaire
  compte +237670000003 "Ibrahim Sawadogo" Membre
  compte +237670000004 "Mariam Kabore"    Membre
  compte +237670000005 "Seydou Ouedraogo" Membre
  compte +237670000011 "Ousmane Zongo"    Membre

  local g; g=$(token +237670000002)
  local t; t=$(psql_c "select id from tontines where nom='Tontine du Marche' limit 1")
  if [ -z "$t" ]; then
    t=$(post -X POST "$API/tontines" -H "Authorization: Bearer $g" \
      -d '{"name":"Tontine du Marche","description":"Epargne mensuelle des commercantes du marche central","contributionAmount":10000,"periodicity":"Monthly","maxMembers":6}' | json '["id"]')
    local code; code=$(curl -sf "$API/tontines/$t/invitation/generer?nombreUsagesMax=10&expirationJours=30" -H "Authorization: Bearer $g" | json '["code"]')
    for tel in +237670000003 +237670000004 +237670000005; do
      local nom; nom=$(psql_c "select nom from utilisateurs where telephone='$tel'")
      post -X POST "$API/tontines/rejoindre" -H "Authorization: Bearer $(token $tel)" \
        -d "{\"code\":\"$code\",\"memberName\":\"$nom\"}" >/dev/null
    done
    echo "Tontine « Tontine du Marche » créée (3 membres, statut Draft)" >&2
    echo "Code d'invitation (10 usages, 30 jours) : $code"
  else
    echo "Tontine de démo déjà présente : $t" >&2
  fi

}

case "${1:-}" in
  seed) seed ;;
  otp)  otp "${2:?telephone}" ;;
  role)
    ADMIN=$(admin_token) || { echo "Connexion de l'administrateur $ADMIN_TEL impossible" >&2; exit 1; }
    definir_role "${2:?telephone}" "${3:?role}" ;;
  *) sed -n 2,10p "$0"; exit 1 ;;
esac
