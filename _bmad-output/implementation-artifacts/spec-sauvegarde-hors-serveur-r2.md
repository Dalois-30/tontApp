---
title: 'Copie des sauvegardes hors du serveur (Cloudflare R2)'
type: 'feature'
created: '2026-12-12'
status: 'done'
baseline_commit: 'c9973d9d5e1918776de7f1e3a0f11e3c5da5ba28'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Les sauvegardes de la base et du `.env` ne sont que sur le serveur : le perdre, c'est perdre aussi les sauvegardes.

**Approach:** Après chaque sauvegarde locale, `prod.sh` en envoie une copie dans un espace R2 privé propre à tontApp, avec les identifiants rangés dans le `.env` du serveur. Un envoi raté fait échouer la sauvegarde de nuit (visible dans systemd) mais ne bloque jamais un déploiement.

</frozen-after-approval>

## Implementation Notes

- Envoi par `curl --aws-sigv4` (déjà sur le serveur) : aucune installation sur la machine partagée. La clé passe par l'entrée standard de curl, jamais en argument.
- Aucune clé R2 dans `.env` : copie désactivée, message clair. Clés partielles : erreur qui les nomme.
- Conservation distante : règle de cycle de vie de l'espace R2 (90 jours), pas de suppression par le script.
- Vérification : `scripts/test-prod-sh.sh` passe ; `prod.sh backup` lancé depuis le poste avec une fausse base contre le vrai espace R2 : deux fichiers relus identiques puis supprimés, mauvaise clé refusée.
- Mise en service : remplir les clés R2_* du `.env` du serveur (choix de la clé par le propriétaire), puis contrôler une vraie sauvegarde.

## Review Triage Log

| # | Constat | Verdict | Preuve / route |
|---|---------|---------|----------------|
| 1 | Envoi lent : déploiement coupé (600 s × 4 par fichier) | high | `command_timeout: 30m` — patch : 45 s, une reprise |
| 2 | `revenir` attend R2 | medium | même cause ; désormais borné à environ 3 min au pire — patch avec 1 |
| 3 | Copies non chiffrées avant envoi | medium | espace privé ; documenté §1.7, signalé au propriétaire |
| 4 | Serveur compromis : copies effaçables | medium | jeton limité à l'espace conseillé §1.7, signalé au propriétaire |
| 5 | Commande d'essai sans journal en cas d'échec | medium | patch (`;`) |
| 6 | Motif du refus R2 perdu | medium | patch (`--fail-with-body`) |
| 7 | `.env` non tenté si la base échoue | medium | patch |
| 8 | Valeurs R2 non contrôlées | medium | patch |
| 9 | Version de curl non contrôlée | low | serveur en 8.5 ; une version trop ancienne échoue bruyamment — rejeté |
| 10 | Espaces avec juridiction | low | patch (documentation) |
| 11 | Échec peu visible | medium | patch : date dans `status` ; service en échec dans systemd |
| 12 | Test « sauvegarde gardée » sans valeur | medium | patch (dossier vidé avant) |
| 13 | Faux curl trop tolérant | medium | patch (arguments vérifiés, échec d'un seul fichier, `revenir`) |
| 14 | Aide affichant une ligne de code | low | patch |
| 15 | Restauration depuis R2 incomplète | medium | patch §6 |
| 16 | Documentation voisine | low | patch §1.7 et §4 |
| 17 | Pas d'envoi réel | medium | fait, voir notes |
