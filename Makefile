# Commandes de dev locales (voir scripts/dev.sh)
.PHONY: help up down api test test-scripts test-lots test-front build restart logs psql reset seed donnees-tutoriel otp dashboard mobile mobile-apk mobile-apk-release memoire-apk

help: ## Liste des commandes
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-10s %s\n", $$1, $$2}'

up: ## Démarre Postgres (5433) + Redis (6380)
	./scripts/dev.sh up

down: ## Arrête l'infra de dev
	./scripts/dev.sh down

api: ## Lance l'API sur http://localhost:5243
	./scripts/dev.sh api

test: test-scripts ## Lance tous les tests
	./scripts/dev.sh test

test-scripts: ## Tests des scripts Python (import de classeur)
	python3 -m pytest -q -p no:cacheprovider scripts/test_import_classeur.py scripts/test_check_domain_coverage.py

test-lots: ## Tests un projet à la fois, selon la mémoire disponible
	./scripts/test-par-lots.sh

test-front: ## Typage, lint et tests du web puis du mobile (comme la CI)
	./scripts/test-front.sh

build: ## Compile la solution
	PATH="$$HOME/.dotnet:$$PATH" DOTNET_ROOT="$$HOME/.dotnet" dotnet build tontApp.slnx

restart: down up ## Redémarre l'infra

logs: ## Logs Postgres + Redis
	docker compose -f docker-compose.dev.yml logs -f

psql: ## Console SQL sur la base de dev
	docker exec -it tontapp-dev-postgres-1 psql -U postgres -d tontinesapp

reset: ## Efface la base de dev (volume Postgres) et relance l'infra
	docker compose -f docker-compose.dev.yml down -v
	./scripts/dev.sh up

seed: ## Crée les comptes et la tontine de démo (API lancée) ; CLASSEUR=fichier.xlsx importe aussi un projet
	DEMO_CLASSEUR="$(CLASSEUR)" ./scripts/demo.sh seed

donnees-tutoriel: ## Après make seed CLASSEUR=… : tontine, trésorière, séance et déclarations filmées dans docs/tutoriel
	python3 scripts/donnees_tutoriel.py

otp: ## Affiche le code OTP d'un numéro : make otp TEL=+237670000010
	@./scripts/demo.sh otp $(TEL)

dashboard: ## Lance le dashboard web sur http://localhost:3000
	cd dashboard && npm run dev

mobile: ## Lance Metro pour l'app Android branchée en USB (adb)
	adb reverse tcp:5243 tcp:5243 && adb reverse tcp:8081 tcp:8081
	cd mobile && EXPO_PUBLIC_API_URL=http://localhost:5243 npx expo start --localhost

# Gradle est gourmand : au moins APK_MIN_MO Mo libres avant de commencer.
APK_MIN_MO ?= 4096
# API appelée par l'APK (essais : l'API locale par adb reverse).
MOBILE_API_URL ?= http://localhost:5243
memoire-apk:
	@libre=$$(awk '/MemAvailable/ {print int($$2/1024)}' /proc/meminfo); \
	  if [ "$$libre" -lt $(APK_MIN_MO) ]; then echo "Mémoire insuffisante : $$libre Mo libres, $(APK_MIN_MO) requis." >&2; exit 1; fi; \
	  echo "▶ $$libre Mo libres"

mobile-apk: memoire-apk ## APK debug arm64, POUR ESSAIS SEULEMENT (non distribuable) : prebuild --clean, bundle JS, gradlew
	cd mobile && CI=1 npx expo prebuild --platform android --clean --no-install
	cd mobile && mkdir -p android/app/src/main/assets && EXPO_PUBLIC_API_URL=$(MOBILE_API_URL) npx expo export:embed \
	  --platform android --dev false --entry-file index.ts \
	  --bundle-output android/app/src/main/assets/index.android.bundle --assets-dest android/app/src/main/res
	cd mobile/android && ANDROID_HOME=$${ANDROID_HOME:-$$HOME/Android/Sdk} ./gradlew app:assembleDebug -PreactNativeArchitectures=arm64-v8a
	@echo "APK d'essai (debug) : mobile/android/app/build/outputs/apk/debug/app-debug.apk"

# APK de production, signé avec la clé de l'association (hors dépôt, DEPLOIEMENT.md §3) :
#   make mobile-apk-release MOBILE_API_URL=https://cotisations.taps.cm
# avec ANDROID_KEYSTORE (chemin du .jks), ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.
mobile-apk-release: memoire-apk ## APK release arm64 signé (production) : MOBILE_API_URL=https://… et ANDROID_KEYSTORE* (voir DEPLOIEMENT.md §3)
	@case "$(MOBILE_API_URL)" in https://*) ;; *) echo "MOBILE_API_URL doit être en https:// (ex. https://cotisations.taps.cm)." >&2; exit 1 ;; esac
	@for v in ANDROID_KEYSTORE ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do \
	  [ -n "$$(printenv $$v)" ] || { echo "$$v manquante (DEPLOIEMENT.md §3)." >&2; exit 1; }; done
	@[ -f "$$ANDROID_KEYSTORE" ] || { echo "Keystore introuvable : $$ANDROID_KEYSTORE" >&2; exit 1; }
	cd mobile && CI=1 npx expo prebuild --platform android --clean --no-install
	cd mobile/android && EXPO_PUBLIC_API_URL=$(MOBILE_API_URL) ANDROID_HOME=$${ANDROID_HOME:-$$HOME/Android/Sdk} \
	  ./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
	@sdk=$${ANDROID_HOME:-$$HOME/Android/Sdk}; apksigner=$$(ls -d "$$sdk"/build-tools/*/apksigner | sort -V | tail -n1); \
	  [ -x "$$apksigner" ] || { echo "apksigner introuvable dans $$sdk/build-tools" >&2; exit 1; }; \
	  "$$apksigner" sign --ks "$$ANDROID_KEYSTORE" --ks-pass env:ANDROID_KEYSTORE_PASSWORD \
	    --ks-key-alias "$$ANDROID_KEY_ALIAS" --key-pass env:ANDROID_KEY_PASSWORD \
	    --out mobile/tontapp-release.apk mobile/android/app/build/outputs/apk/release/app-release.apk && \
	  "$$apksigner" verify --print-certs mobile/tontapp-release.apk | head -n 3
	@echo "APK de production signé : mobile/tontapp-release.apk"
