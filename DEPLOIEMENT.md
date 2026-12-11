# Déploiement en production

tontApp de l'association « Projet Jeunesse Lumière Santé et Vie » : **https://cotisations.taps.cm**.

```
poste ──./publier.sh──▶ pronto625/tontapp (branche deploy)
                        └─ GitHub Actions (.github/workflows/deployer.yml)
                           1. tests (.github/workflows/ci.yml)
                           2. images linux/arm64 → ghcr.io/pronto625/tontapp/{api,dashboard}
                           3. dépôt de docker-compose.yml + prod.sh dans ~/tontapp/.arrivee/ (scp)
                           4. ssh : prod.sh deployer
serveur ~/tontapp : docker-compose.yml, prod.sh, .env, unités de sauvegarde. Ni source, ni git, ni construction.

Internet ─https─▶ Traefik de l'hôte (traefik-public, websecure, certificat mytlschallenge)
                    cotisations.taps.cm/api/v1/…  ─▶ api:8080  (web et application mobile)
                    cotisations.taps.cm/…         ─▶ dashboard:3000
                  api ─▶ postgres, redis (réseau interne tontapp_tontapp, aucun port sur l'hôte)
```

Le serveur est **partagé** (Oracle, ARM64) : tontApp n'y touche à rien d'autre que son projet
compose `tontapp` (conteneurs `tontapp-*`, volumes `tontapp_*`, réseau `tontapp_tontapp`) et
rejoint le réseau existant `traefik-public`. `/hangfire`, `/metrics` et `/health` de l'API ne sont
pas publiés (seul `/api/v1` est routé vers l'API). Hangfire (rappels, récapitulatifs) tourne dans
l'API : pas de conteneur à part, ni pgAdmin, ni Grafana, ni Prometheus en production.

Aucune adresse IP, aucun accès SSH ni aucun secret n'est écrit dans ce dépôt : ils sont dans les
secrets GitHub de l'environnement `production` et dans `~/tontapp/.env` sur le serveur.

## 1. Préparation unique

### 1.1 DNS

Chez le gestionnaire de la zone `taps.cm` : enregistrement **A** `cotisations` → IP publique du
serveur, **non proxifié** (nuage gris s'il s'agit de Cloudflare : le Traefik de l'hôte obtient
lui-même le certificat par défi TLS, et doit voir l'IP réelle des clients). Vérifier :

```bash
dig +short cotisations.taps.cm     # doit afficher l'IP du serveur
```

### 1.2 Dépôt `pronto625/tontapp` et remote `pronto`

Le dépôt privé `pronto625/tontapp` reçoit la branche `deploy`. Sur le poste de développement :

```bash
git remote add pronto https://github.com/pronto625/tontapp.git   # ou git@github.com:pronto625/tontapp.git
```

Puis créer l'environnement `production` du dépôt (*Settings → Environments*, ou
`gh api -X PUT repos/pronto625/tontapp/environments/production`). Facultatif : *Required
reviewers*, pour que chaque déploiement attende une approbation après la construction des images.

### 1.3 Accès SSH du workflow au serveur

Une clé dédiée, ajoutée à `~/.ssh/authorized_keys` de l'utilisateur de déploiement (membre du
groupe `docker`), puis les secrets de l'environnement `production` :

```bash
ssh-keygen -t ed25519 -f tontapp_ci -N '' -C tontapp-ci
ssh-copy-id -i tontapp_ci.pub <utilisateur>@<ip-du-serveur>
for s in DEPLOY_SSH_HOST DEPLOY_SSH_USER DEPLOY_SSH_PORT; do
  gh secret set "$s" --env production -R pronto625/tontapp      # valeur saisie au clavier
done
gh secret set DEPLOY_SSH_PRIVATE_KEY --env production -R pronto625/tontapp < tontapp_ci
rm tontapp_ci tontapp_ci.pub
```

**`DEPLOY_SSH_FINGERPRINT`** : empreinte SHA256 de la clé d'hôte du serveur ; le workflow refuse
de se connecter si le serveur présente une autre clé (serveur usurpé, adresse détournée). Les
actions `appleboy/scp-action` et `ssh-action` négocient d'abord la clé d'hôte **ECDSA** : c'est
donc l'empreinte de cette clé qu'il faut donner, pas celle d'Ed25519 ou de RSA. La lire **sur le
serveur** (pas à travers le réseau, qui pourrait être détourné) :

```bash
ssh-keygen -lf /etc/ssh/ssh_host_ecdsa_key.pub | awk '{print $2}'   # SHA256:…
```

Contrôle depuis le poste : la même valeur doit apparaître dans

```bash
ssh-keyscan -t ecdsa -p <port> <ip-du-serveur> 2>/dev/null | ssh-keygen -lf - | awk '{print $2}'
```

Si le serveur n'a pas de clé ECDSA (fichier absent), en créer une une fois
(`sudo ssh-keygen -A`, puis `sudo systemctl reload ssh`) ; à défaut, donner l'empreinte de la clé
que `ssh-keyscan -p <port> <ip>` liste en premier. Puis
`gh secret set DEPLOY_SSH_FINGERPRINT --env production -R pronto625/tontapp` (valeur `SHA256:…`
saisie au clavier). À refaire si le serveur est réinstallé.

### 1.4 Accès du serveur au registre : rien à créer

Aucun jeton personnel. À chaque déploiement, le travail `deploy` transmet par SSH son propre
`GITHUB_TOKEN` (droit `packages: read`, valable le temps du travail) à `prod.sh`, qui se connecte à
ghcr.io dans `~/tontapp/.docker/` (celle de l'hôte, `~/.docker`, n'est jamais touchée), télécharge
les images, puis se déconnecte. Rien n'expire donc côté serveur.

Conséquence : hors d'un déploiement, le serveur ne peut rien télécharger. `./prod.sh revenir`
n'en a pas besoin (images déjà présentes, gardées par le nettoyage, §5). Les paquets
`ghcr.io/pronto625/tontapp/*` sont créés par ce dépôt au premier déploiement et lui restent
rattachés : ne pas retirer l'accès du dépôt dans les réglages du paquet.

### 1.5 Serveur : dossier, `.env`, dossier des sauvegardes

```bash
mkdir -p ~/tontapp && cd ~/tontapp
# Coller le contenu de deploiement/env.exemple du dépôt, puis remplir :
nano .env && chmod 600 .env
sudo install -d -o "$USER" -g "$USER" -m 700 /var/backups/tontapp
docker network inspect traefik-public >/dev/null && echo "réseau du Traefik présent"
```

`deploiement/env.exemple` n'est pas envoyé au serveur : copier son contenu depuis le dépôt et le
coller dans `~/tontapp/.env`. Y remplir : `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET_KEY`
(**lettres et chiffres seulement**, `openssl rand -hex 32` ; `prod.sh` refuse tout autre caractère,
qui casserait les chaînes de connexion), le premier administrateur (`AMORCAGE_ADMIN_*`), les clés
SMS Africa's Talking, et `TRAEFIK_CONTENEUR` si le conteneur Traefik de l'hôte ne s'appelle pas
`traefik-traefik-1` (`docker ps --format '{{.Names}}' | grep -i traefik`). Laisser vides
`TONTAPP_PROXY_DE_CONFIANCE`, `TONTAPP_API_IMAGE` et `TONTAPP_DASHBOARD_IMAGE` : `prod.sh` les
écrit. **Sans `.env`, le déploiement s'arrête avant toute modification.**

IP réelle des clients : l'API ne croit l'en-tête `X-Forwarded-For` que du Traefik de l'hôte, dont
`prod.sh` relit l'adresse sur `traefik-public` à chaque déploiement et à chaque `./prod.sh up`
(`TONTAPP_PROXY_DE_CONFIANCE`). Si Traefik est recréé et change d'adresse, lancer `./prod.sh up`.

Le premier administrateur est créé au premier démarrage s'il n'y en a aucun. Se connecter, changer
son mot de passe, puis vider `AMORCAGE_ADMIN_MOT_DE_PASSE` dans `.env`.

### 1.6 Sauvegarde quotidienne (timer systemd)

Après le premier déploiement (les unités sont alors dans `~/tontapp`) :

```bash
cd ~/tontapp
for u in tontapp-backup.service tontapp-backup.timer; do
  sed "s|@UTILISATEUR@|$USER|g; s|@DOSSIER@|$HOME/tontapp|g" "$u" | sudo tee "/etc/systemd/system/$u" >/dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable --now tontapp-backup.timer
systemctl list-timers tontapp-backup.timer       # prochaine exécution (chaque nuit, 02:30)
sudo systemctl start tontapp-backup.service      # essai immédiat
ls -l /var/backups/tontapp
```

Chaque nuit : `pg_dump` compressé (`tontapp-AAAA-MM-JJ_HHMMSS.sql.gz`) et une copie de `.env`
(`env-AAAA-MM-JJ.sauvegarde`, sans laquelle rien ne se restaure), 14 jours gardés. Le journal :
`journalctl -u tontapp-backup.service`. Copier régulièrement ce dossier hors du serveur.

## 2. Publier une version

Depuis le poste, sur `master` à jour avec `origin/master` et un arbre propre :

```bash
./publier.sh
```

Il pousse `HEAD` sur `pronto:deploy`. Le workflow « deployer » (onglet *Actions* de
`pronto625/tontapp`) :

1. lance les travaux de `ci.yml` suivants : `build-and-test` (compilation et tests .NET, API sur
   conteneurs, seuil de couverture du domaine), `deploiement` (shellcheck et
   `scripts/test-prod-sh.sh`), `front` (typage, lint, tests et construction du tableau de bord ;
   typage, lint, tests et bundle du mobile). `android-apk` et `docker-build` ne tournent pas ;
2. calcule l'étiquette de chaque image d'après son contenu (`src/` et les fichiers de construction
   de la racine pour l'API, `dashboard/` pour le tableau de bord, plus `deploiement/epoque`) ; une
   image déjà publiée n'est pas reconstruite. Registre injoignable : échec explicite ;
3. construit et publie les images manquantes en `linux/arm64`, puis **les essaie** sous émulation
   (API avec PostgreSQL et Redis arm64 : `/health` doit répondre 200 ; tableau de bord : `/login`) ;
4. dépose `docker-compose.yml`, `prod.sh`, les unités de sauvegarde et la liste des images
   (épinglées `…@sha256:…`) dans `~/tontapp/.arrivee/` ;
5. lance `prod.sh deployer`, qui :
   - contrôle `.env` (clés, caractères des secrets), les images, le réseau `traefik-public`,
     l'adresse du Traefik et la configuration compose (rien n'est modifié si un contrôle échoue) ;
   - si les images sont celles déjà en service : ne télécharge rien, ne redémarre rien si le
     fichier compose est identique (sinon : sauvegarde, puis mise à jour des services) ;
   - sinon : télécharge les images (les services en place ne sont pas touchés si cela échoue),
     **sauvegarde la base**, puis seulement installe les nouveaux fichiers (si la sauvegarde
     échoue, rien n'est installé ni modifié) ;
   - écrit les nouvelles images dans `.env`, recrée ce qui change, attend la santé de tous les
     services (l'API applique ses migrations au démarrage) ;
   - **si la nouvelle version n'est pas saine, revient seul aux images précédentes** et échoue ;
   - une fois sain, supprime les anciennes images tontApp (garde celles en service et les
     précédentes : le disque du serveur est partagé).

Seule la branche `deploy` construit et déploie : *Run workflow* lancé depuis une autre branche ne
fait que les tests. Un seul déploiement à la fois : si plusieurs `./publier.sh` se suivent pendant
un déploiement, seul le dernier attend son tour, ceux d'entre les deux sont annulés sans tourner
(c'est sans conséquence : le dernier contient tout).

Tout reconstruire (correctif d'une image de base) : *Actions → deployer → Run workflow*, case
« reconstruire », ou incrémenter `deploiement/epoque`.

Vérifier :

```bash
curl -sI https://cotisations.taps.cm/login | head -1                 # tableau de bord
curl -s -o /dev/null -w '%{http_code}\n' https://cotisations.taps.cm/api/v1/auth/login -X POST \
  -H 'Content-Type: application/json' -d '{}'                         # API : 400, pas 404/502
curl -s -o /dev/null -w '%{http_code}\n' https://cotisations.taps.cm/hangfire   # 404 : non publié
```

## 3. Application mobile

L'APK appelle `https://cotisations.taps.cm/api/v1/…`.

- EAS : `cd mobile && eas build -p android --profile production-apk` (APK à distribuer) ou
  `--profile production` (bundle pour le Play Store) ; tous deux avec
  `EXPO_PUBLIC_API_URL=https://cotisations.taps.cm` (`mobile/eas.json`).
- Sans EAS, sur le poste : APK **release signé** avec la clé de l'association :

  ```bash
  export ANDROID_KEYSTORE=~/cles/tontapp-release.jks ANDROID_KEY_ALIAS=tontapp
  read -rs ANDROID_KEYSTORE_PASSWORD && export ANDROID_KEYSTORE_PASSWORD
  read -rs ANDROID_KEY_PASSWORD && export ANDROID_KEY_PASSWORD
  make mobile-apk-release MOBILE_API_URL=https://cotisations.taps.cm   # → mobile/tontapp-release.apk
  ```

  Créer la clé **une seule fois**, hors du dépôt, et la sauvegarder (gestionnaire de mots de passe
  pour les mots de passe, copie du `.jks` hors du poste) : sans elle, aucune mise à jour de
  l'application installée n'est possible.

  ```bash
  mkdir -p ~/cles && keytool -genkeypair -v -keystore ~/cles/tontapp-release.jks -alias tontapp \
    -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Projet Jeunesse Lumiere, O=PJLSV, C=CM"
  ```

- `make mobile-apk` produit un APK **debug, pour essais seulement** (non distribuable).

## 4. Exploitation (sur le serveur, dans `~/tontapp`)

```bash
./prod.sh status        # services, images en service, dernier déploiement, dernière sauvegarde
./prod.sh logs api      # journaux (suivi) ; sans nom : tous les services
./prod.sh backup        # sauvegarde immédiate de la base
./prod.sh up            # (re)démarrer avec les images de .env
```

## 5. Revenir à la version précédente

```bash
cd ~/tontapp && ./prod.sh revenir
```

Il sauvegarde la base, remet les images du déploiement réussi précédent et vérifie leur santé.
Relancé, il rétablit la version quittée. Il n'a pas besoin du registre : les images précédentes
sont gardées sur le serveur par le nettoyage ; si elles manquent, il s'arrête sans rien changer
(redéployer alors cette version). Pour revenir plus loin : annuler les changements sur
`master` (`git revert`), pousser, puis `./publier.sh` (les images d'un contenu déjà publié ne sont
pas reconstruites).

**Attention aux migrations** : si la version quittée avait migré la base, l'ancienne API peut ne
pas fonctionner avec le nouveau schéma. Dans ce cas, restaurer la sauvegarde faite juste avant le
déploiement (§6).

## 6. Restaurer une sauvegarde

```bash
cd ~/tontapp
ls -t /var/backups/tontapp/tontapp-*.sql.gz | head        # choisir la sauvegarde
./prod.sh backup                                          # garder l'état actuel, par prudence
docker compose -p tontapp stop api dashboard
docker compose -p tontapp exec -T postgres sh -c \
  'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
gunzip -c /var/backups/tontapp/tontapp-AAAA-MM-JJ_HHMMSS.sql.gz \
  | docker compose -p tontapp exec -T postgres sh -c 'psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
./prod.sh up
```

Si les images en service sont plus récentes que la sauvegarde, l'API rejoue ses migrations au
démarrage. Restauration sur un serveur neuf : refaire le §1, remettre le `.env` sauvegardé
(`env-*.sauvegarde`), déployer (§2), puis restaurer comme ci-dessus.
