#!/usr/bin/env python3
"""
Importe un classeur Excel de cotisations (format « GESTION_COTISATIONS ») dans un projet collectif.

Lit :
  - PARAMETRES : nom de l'association, paliers de cotisation
  - MEMBRES : ID, Nom, Prénom, Date d'adhésion, Palier
  - COTISATIONS_AAAA : pour chaque mois, Montant | Moyen | Date

Crée le projet (paliers, échéancier mensuel couvrant les feuilles), l'ouvre, inscrit les membres
comme participants sans compte et importe chaque paiement à sa date, déjà validé.

Usage (démo) :
  python3 scripts/import_classeur.py CLASSEUR.xlsx [--unite 1000] [--api http://localhost:5243/api/v1]
         [--tel +237670000002] [--mdp Demo2026!] [--comptes] [--membres] [--dry-run]

--unite : facteur appliqué aux montants du classeur (1000 si « 15 » signifie 15 000 FCFA).
--comptes : lie chaque participant au compte qui porte son numéro (colonne Telephone du classeur,
            sinon numéro de démo +2376900000NN dérivé de l'ID M0NN) ; les comptes doivent exister.
--membres : affiche « telephone<TAB>Prénom NOM » pour chaque membre, puis s'arrête (sert à créer les comptes).

Mode production (--telephones) :
  python3 scripts/import_classeur.py CLASSEUR.xlsx --telephones telephones.csv \
         --sortie-acces ~/acces-association.csv --responsable M011 --tresorier M011 \
         --api https://.../api/v1 --tel +2376XXXXXXXX [--dry-run]

  Le classeur fait foi pour les paliers et les paiements ; le fichier --telephones (lignes
  « reference;telephone », ex. « M011;6XXXXXXXX », lignes vides et « # » ignorées) ne sert qu'aux
  numéros. Aucun numéro n'est inventé : un membre absent du fichier devient participant sans compte.

  Procédure :
    1. Recopier la fiche papier dans telephones.csv, HORS du dépôt (données personnelles ; refusé sinon).
    2. Lancer avec --dry-run : le fichier est validé (référence inconnue, numéro invalide, doublon,
       responsable/trésorier inconnu ou sans numéro → arrêt, ligne citée), puis l'API est vérifiée
       en lecture seule (connexion Admin, rôle Admin, nom du projet libre) ; rien n'est écrit.
    3. Relancer sans --dry-run. --tel (numéro du compte Admin) est obligatoire ; mot de passe demandé,
       ou variable TONTAPP_MDP, ou --mdp. Le script s'arrête si un projet du même nom existe déjà.
       Pour chaque membre ayant un numéro, l'Admin crée un compte avec un mot de passe provisoire
       aléatoire (à changer à la première connexion). Un compte existant (le vôtre, ou déjà créé)
       est réutilisé sans nouveau mot de passe et noté « existant ».
       Le projet est créé, ouvert, importé avec la liaison aux comptes, puis le responsable et le
       trésorier sont nommés ; leurs comptes (créés ou existants, sauf Admin) ont le rôle Gestionnaire.
       En cas d'échec en cours de route, le script affiche ce qui a été écrit (comptes, projet) et la reprise.
    4. Les accès (reference;nom;telephone;mot_de_passe) sont écrits dans --sortie-acces, créé en
       mode 600, hors du dépôt, jamais écrasé. La sortie standard n'affiche ni numéro ni mot de passe.
       Remettre chaque accès à son membre, puis détruire le fichier.
"""
import argparse
import datetime as dt
import getpass
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl

MOIS = {"janv": 1, "fevr": 2, "févr": 2, "mars": 3, "avri": 4, "avr": 4, "mai": 5, "juin": 6, "juil": 7,
        "aout": 8, "août": 8, "sept": 9, "octo": 10, "oct": 10, "nove": 11, "nov": 11, "dece": 12, "déc": 12, "dec": 12}


def num(v):
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def date_cell(v):
    if isinstance(v, dt.datetime):
        return v
    if isinstance(v, (int, float)):  # Excel serial date
        return dt.datetime(1899, 12, 30) + dt.timedelta(days=float(v))
    if isinstance(v, str):
        for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
            try:
                return dt.datetime.strptime(v.strip(), fmt)
            except ValueError:
                pass
    return None


def telephone(cellule, ref):
    """Number from the workbook, else a demo number derived from the member ID (M001 -> +237690000001)."""
    chiffres = "".join(c for c in str(cellule or "") if c.isdigit())
    if len(chiffres) == 9:
        return "+237" + chiffres
    if len(chiffres) == 12 and chiffres.startswith("237"):
        return "+" + chiffres
    n = "".join(c for c in ref if c.isdigit())
    return f"+237690000{int(n):03d}" if n else None


def lire(path, unite, demo=True):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)

    association, paliers = None, []
    for row in wb["PARAMETRES"].iter_rows(values_only=True):
        if row[0] == "Association":
            association = str(row[1]).strip()
        elif isinstance(row[0], (int, float)) and num(row[1]) is not None:
            paliers.append(num(row[1]) * unite)

    membres = {}
    for row in wb["MEMBRES"].iter_rows(min_row=2, values_only=True):
        ref, nom, prenom = row[0], row[1], row[2]
        if not ref or not nom:
            continue
        nom_complet = f"{str(nom).strip()} {str(prenom or '').strip()}".strip()
        membres[nom_complet.upper()] = {
            "reference": str(ref), "nom": nom_complet, "telephone": telephone(row[4], str(ref)) if demo else None,
            # Account display name, first name first: the app greets "Bonjour <first word>".
            "nomCompte": f"{str(prenom or '').strip()} {str(nom).strip()}".strip(),
            "palier": (num(row[7]) or paliers[0] / unite) * unite,
            "dateAdhesion": (date_cell(row[6]) or dt.datetime(2000, 1, 1)).strftime("%Y-%m-%dT00:00:00"),
            "statut": str(row[9]).strip() if row[9] else None,
            "sexe": str(row[3]).strip() if row[3] else None,
        }

    paiements, mois_couverts = [], []
    for ws in wb.worksheets:
        if not ws.title.startswith("COTISATIONS_"):
            continue
        annee = int(ws.title.split("_")[1])
        rows = list(ws.iter_rows(values_only=True))
        entete = rows[2]
        colonnes = []  # (index of Montant column, month)
        for i, v in enumerate(entete):
            if isinstance(v, str) and v.strip().lower()[:4] in MOIS:
                colonnes.append((i, MOIS[v.strip().lower()[:4]]))
        mois_couverts += [(annee, m) for _, m in colonnes]
        for row in rows[4:]:
            if not row or not row[1] or str(row[1]).strip().upper().startswith("TOTAL"):
                continue
            m = membres.get(str(row[1]).strip().upper())
            if m is None:
                print(f"  ! membre inconnu dans {ws.title} : {row[1]}", file=sys.stderr)
                continue
            for i, mois in colonnes:
                montant = num(row[i]) if i < len(row) else None
                if not montant or montant <= 0:
                    continue
                moyen = row[i + 1] if i + 1 < len(row) and row[i + 1] not in (None, "-") else "non précisé"
                quand = date_cell(row[i + 2]) if i + 2 < len(row) else None
                quand = quand or dt.datetime(annee, mois, 15)
                paiements.append({"reference": m["reference"], "montant": montant * unite,
                                  "date": quand.strftime("%Y-%m-%dT12:00:00"), "moyen": str(moyen)})

    debut = min(mois_couverts)
    fin = max(mois_couverts)
    nb = (fin[0] - debut[0]) * 12 + fin[1] - debut[1] + 1
    return {
        "association": association, "paliers": sorted(set(paliers)), "membres": list(membres.values()),
        "paiements": paiements, "debut": f"{debut[0]}-{debut[1]:02d}-01", "nombreEcheances": nb,
    }


def requete(api, methode, chemin, corps=None, jeton=None):
    """HTTP call: (status, body). Status 0 when the API cannot be reached or answers something that is not JSON."""
    req = urllib.request.Request(api + chemin, method=methode, data=None if corps is None else json.dumps(corps).encode(),
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {jeton}"} if jeton else {})})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            texte = r.read()
            try:
                return r.status, json.loads(texte or b"{}")
            except ValueError:
                return 0, {"error": f"réponse illisible (pas du JSON) avec le statut {r.status}"}
    except urllib.error.HTTPError as e:
        texte = e.read().decode(errors="replace")
        try:
            return e.code, json.loads(texte or "{}")
        except ValueError:
            return e.code, {"error": texte[:300]}
    except (urllib.error.URLError, OSError) as e:  # refused, DNS, timeout
        return 0, {"error": f"API injoignable ({getattr(e, 'reason', e)})"}


class EchecApi(Exception):
    """The API refused or could not be reached; the message is safe to print (numbers masked)."""


def masquer(texte):
    """Phone-like runs of 6 digits or more (spaces, dots, dashes allowed) replaced by « *** »."""
    return re.sub(r"\+?\d(?:[ .\-]?\d){5,}", "***", texte)


def appel(api, methode, chemin, corps=None, jeton=None, accepter=()):
    """Body of a 2xx answer; with accepter, (status, body) for a 2xx or an accepted status. Else EchecApi."""
    code, corps_reponse = requete(api, methode, chemin, corps, jeton)
    if not 200 <= code < 300 and code not in accepter:
        detail = corps_reponse.get("error", corps_reponse) if isinstance(corps_reponse, dict) else corps_reponse
        raise EchecApi(f"Erreur {code or 'réseau'} sur {chemin.split('?')[0]} : {masquer(str(detail))[:300]}")
    return (code, corps_reponse) if accepter else corps_reponse


def pl(n, singulier, pluriel=None):
    """« 1 membre », « 0 membre », « 2 membres » (French: plural from 2)."""
    return f"{n} {singulier if n < 2 else pluriel or singulier + 's'}"


# ── Production mode ─────────────────────────────────────────────────

DEPOT = Path(__file__).resolve().parents[1]
# No ambiguous characters: 0/O, 1/l/I.
MAJUSCULES = "ABCDEFGHJKLMNPQRSTUVWXYZ"
MINUSCULES = "abcdefghijkmnopqrstuvwxyz"
CHIFFRES = "23456789"
NOM_MAX = 100


def mot_de_passe_provisoire(longueur=12):
    """Random provisional password: >= 10 characters, upper, lower and digit, no ambiguous character."""
    alphabet = MAJUSCULES + MINUSCULES + CHIFFRES
    while True:
        mdp = "".join(secrets.choice(alphabet) for _ in range(max(longueur, 10)))
        if any(c in MAJUSCULES for c in mdp) and any(c in MINUSCULES for c in mdp) and any(c in CHIFFRES for c in mdp):
            return mdp


def normaliser(numero):
    """Cameroonian number as +237XXXXXXXXX, or None when it is not 9 digits (with or without 237)."""
    brut = str(numero or "").strip()
    chiffres = "".join(c for c in brut if c.isdigit())
    if any(c.isalpha() for c in brut):
        return None
    if len(chiffres) == 12 and chiffres.startswith("237"):
        chiffres = chiffres[3:]
    elif len(chiffres) == 14 and chiffres.startswith("00237"):
        chiffres = chiffres[5:]
    return "+237" + chiffres if len(chiffres) == 9 and chiffres[0] in "26" else None


def lire_telephones(path, references):
    """{reference: +237...} from « reference;telephone » lines, and the list of errors (line cited, never the number)."""
    connues = {r.upper(): r for r in references}
    numeros, vus, erreurs = {}, {}, []
    try:
        brut = Path(path).expanduser().read_bytes()
    except OSError as e:
        return numeros, [f"fichier des téléphones illisible ({e.strerror or e})"]
    for encodage in ("utf-8-sig", "cp1252"):
        try:
            texte = brut.decode(encodage)
            break
        except UnicodeDecodeError:
            texte = None
    if texte is None:
        return numeros, ["fichier des téléphones illisible (encodage ni UTF-8 ni Windows-1252)"]
    premiere = True
    for i, ligne in enumerate(texte.splitlines(), 1):
        ligne = ligne.strip()
        if not ligne or ligne.startswith("#"):
            continue
        parts = [x.strip() for x in ligne.replace(",", ";").replace("\t", ";").split(";")]
        if premiere:
            premiere = False
            if parts[0].lower() in ("reference", "référence", "ref", "id"):
                continue
        if len(parts) != 2 or not parts[0]:
            erreurs.append(f"ligne {i} : format attendu « reference;telephone »")
            continue
        ref = connues.get(parts[0].upper())
        if ref is None:
            erreurs.append(f"ligne {i} : référence inconnue dans le classeur ({masquer(parts[0])})")
            continue
        tel = normaliser(parts[1])
        if tel is None:
            erreurs.append(f"ligne {i} : numéro invalide pour {ref} (9 chiffres attendus)")
            continue
        if ref in numeros:
            erreurs.append(f"ligne {i} : référence {ref} en double")
            continue
        if tel in vus:
            erreurs.append(f"ligne {i} : numéro de {ref} identique à celui de {vus[tel]}")
            continue
        numeros[ref], vus[tel] = tel, ref
    return numeros, erreurs


def dans_le_depot(path):
    p = Path(path).expanduser().resolve()
    return p == DEPOT or DEPOT in p.parents


def preparer_production(d, a):
    """Every local check before any write; exits with all the errors at once."""
    erreurs = []
    if not (d["association"] or "").strip() or d["association"] == "None":
        erreurs.append("nom de l'association absent du classeur (PARAMETRES, ligne « Association »)")
    if dans_le_depot(a.telephones):
        erreurs.append("--telephones doit être hors du dépôt (données personnelles)")
        numeros = {}
    else:
        numeros, e = lire_telephones(a.telephones, [m["reference"] for m in d["membres"]])
        erreurs += e
    for m in d["membres"]:
        m["telephone"] = numeros.get(m["reference"])
        if m["telephone"] and len(m["nomCompte"]) > NOM_MAX:
            erreurs.append(f"{m['reference']} : nom du compte trop long ({len(m['nomCompte'])} caractères, {NOM_MAX} au plus)")
    par_ref = {m["reference"].upper(): m for m in d["membres"]}
    for option, ref in (("--responsable", a.responsable), ("--tresorier", a.tresorier)):
        if ref is None:
            continue
        m = par_ref.get(ref.upper())
        if m is None:
            erreurs.append(f"{option} {ref} : référence inconnue dans le classeur")
        elif not m["telephone"]:
            erreurs.append(f"{option} {ref} : ce membre n'a pas de numéro, donc pas de compte")
    if not a.dry_run and not a.sortie_acces:
        erreurs.append("--sortie-acces est obligatoire (fichier privé des accès, hors du dépôt)")
    if a.sortie_acces:
        sortie = Path(a.sortie_acces).expanduser()
        if dans_le_depot(sortie):
            erreurs.append("--sortie-acces doit être hors du dépôt (données personnelles)")
        elif sortie.exists():
            erreurs.append("--sortie-acces existe déjà : il n'est jamais écrasé, choisissez un autre fichier")
        elif not sortie.resolve().parent.is_dir():
            erreurs.append("--sortie-acces : le dossier n'existe pas")
        elif not os.access(sortie.resolve().parent, os.W_OK | os.X_OK):
            erreurs.append("--sortie-acces : impossible d'écrire dans ce dossier")
    if erreurs:
        sys.exit("Import arrêté, rien n'a été écrit :\n  - " + "\n  - ".join(erreurs))
    bureau = {r for r in (a.responsable, a.tresorier) if r}
    return {
        "responsable": par_ref[a.responsable.upper()]["reference"] if a.responsable else None,
        "tresorier": par_ref[a.tresorier.upper()]["reference"] if a.tresorier else None,
        "bureau": {par_ref[r.upper()]["reference"] for r in bureau},
        "avec": [m for m in d["membres"] if m["telephone"]],
        "sans": [m for m in d["membres"] if not m["telephone"]],
    }


def verifier_api(d, a):
    """Read-only checks, also run by --dry-run: Admin login, Admin role, no project of the same name. (jeton, admin id)."""
    mdp = a.mdp or os.environ.get("TONTAPP_MDP") or getpass.getpass("Mot de passe Admin : ")
    try:
        code, login = appel(a.api, "POST", "/auth/login", {"telephone": a.tel, "motDePasse": mdp}, accepter=(400, 401, 403))
        if code >= 300:
            sys.exit("Connexion Admin refusée (numéro --tel ou mot de passe) : rien n'a été écrit.")
        jeton = login["accessToken"]
        code, _ = appel(a.api, "GET", "/admin/utilisateurs?pageSize=1", jeton=jeton, accepter=(401, 403))
        if code >= 300:
            sys.exit("Le compte --tel n'est pas Admin, ou doit d'abord changer son mot de passe : rien n'a été écrit.")
        nom = d["association"].strip().casefold()
        if any(str(p.get("nom", "")).strip().casefold() == nom for p in appel(a.api, "GET", "/projets", jeton=jeton)):
            sys.exit(f"Un projet nommé « {d['association']} » existe déjà : import arrêté, rien n'a été écrit.")
    except EchecApi as e:
        sys.exit(f"{e}\nRien n'a été écrit.")
    return jeton, login.get("utilisateurId")


def ouvrir_acces(path):
    """Private access file: created (never overwritten) with mode 600, header written."""
    fd = os.open(Path(path).expanduser(), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.fchmod(fd, 0o600)
    f = os.fdopen(fd, "w", encoding="utf-8")
    f.write("reference;nom;telephone;mot_de_passe\n")
    f.flush()
    return f


def compte_existant(api, jeton, tel):
    """(id, role) of the existing account with this phone number, through the admin search."""
    r = appel(api, "GET", "/admin/utilisateurs?" + urllib.parse.urlencode({"recherche": tel, "pageSize": 100}), jeton=jeton)
    for u in (r.get("items", []) if isinstance(r, dict) else []):
        if u.get("telephone") == tel:
            return u["id"], u.get("role")
    raise EchecApi("Compte existant introuvable dans la liste de l'Admin (membre du bureau) : arrêt avant la création du projet.")


def importer_production(d, plan, a, fcfa, attendu, jeton, admin_id):
    admin_tel = normaliser(a.tel)
    sortie = Path(a.sortie_acces).expanduser()
    etat = {"crees": [], "existants": [], "projet": None, "etape": "création des comptes"}
    try:
        _importer(d, plan, a, attendu, jeton, admin_id, admin_tel, sortie, etat)
    except EchecApi as e:
        sys.exit(rapport_interruption(e, etat, sortie))
    p, r = etat["resultat"]
    print(f"Projet {p['id']} : {pl(r['participants'], 'participant')}, {pl(r['paiements'], 'paiement importé', 'paiements importés')}, "
          f"collecté {fcfa(p['totalCollecte'])} ({p['progression']} %), journal {'intègre' if p['journalValide'] else 'ALTÉRÉ'}")
    existants = etat["existants"]
    print(f"Comptes : {pl(len(etat['crees']), 'créé')}, {pl(len(existants), 'existant')}"
          + (f" ({', '.join(existants)})" if existants else "") + f", {pl(len(plan['sans']), 'participant sans compte', 'participants sans compte')}")
    if plan["responsable"] or plan["tresorier"]:
        print(f"Bureau : responsable {plan['responsable'] or 'Admin'}, trésorier {plan['tresorier'] or 'Admin'}")
    print(f"Accès écrits dans {sortie} (mode 600) : à remettre à chaque membre, puis à détruire.")


def _importer(d, plan, a, attendu, jeton, admin_id, admin_tel, sortie, etat):
    # Accounts: a provisional password for each new one, written at once to the private file (not lost on a crash).
    ids, roles = {}, {}
    with ouvrir_acces(sortie) as acces:
        for m in plan["avec"]:
            ref, mot_de_passe, cree = m["reference"], None, False
            if m["telephone"] == admin_tel:
                ids[ref], roles[ref] = admin_id, "Admin"  # the Admin seeded by configuration: reused, never a password
            else:
                mot_de_passe = mot_de_passe_provisoire()
                role = "Gestionnaire" if ref in plan["bureau"] else "Membre"
                code, r = appel(a.api, "POST", "/admin/utilisateurs", {
                    "telephone": m["telephone"], "nom": m["nomCompte"], "motDePasse": mot_de_passe, "role": role,
                }, jeton, accepter=(409,))
                cree = 200 <= code < 300
                if cree:
                    ids[ref], roles[ref] = (r.get("id") if isinstance(r, dict) else None), role
            acces.write(f"{ref};{m['nomCompte']};{m['telephone']};{mot_de_passe if cree else 'existant'}\n")
            acces.flush()
            (etat["crees"] if cree else etat["existants"]).append(ref)
            if cree and not ids[ref]:
                raise EchecApi(f"Compte de {ref} créé mais l'API n'a pas renvoyé son identifiant.")

    # Bureau accounts resolved before the project exists; an existing one gets the platform role Gestionnaire.
    etat["etape"] = "préparation du bureau"
    for ref in sorted(plan["bureau"]):
        if ref not in ids:
            tel = next(m["telephone"] for m in plan["avec"] if m["reference"] == ref)
            ids[ref], roles[ref] = compte_existant(a.api, jeton, tel)
        if roles[ref] not in ("Admin", "Gestionnaire"):
            appel(a.api, "PUT", f"/admin/utilisateurs/{ids[ref]}/role", {"nouveauRole": "Gestionnaire"}, jeton)
            roles[ref] = "Gestionnaire"

    etat["etape"] = "création du projet"
    projet = appel(a.api, "POST", "/projets", {
        "nom": d["association"], "description": "Importé du classeur Excel de cotisations",
        "objectif": attendu, "paliers": d["paliers"], "periodicite": "Monthly",
        "dateDebut": d["debut"], "nombreEcheances": d["nombreEcheances"],
    }, jeton)
    etat["projet"] = projet["id"]
    etat["etape"] = "ouverture du projet"
    appel(a.api, "POST", f"/projets/{projet['id']}/ouvrir", {}, jeton)
    etat["etape"] = "import des participants et des paiements"
    r = appel(a.api, "POST", f"/projets/{projet['id']}/import", {
        "participants": [{k: m[k] for k in ("reference", "nom", "palier", "dateAdhesion", "sexe", "statut")}
                         | ({"telephone": m["telephone"]} if m["telephone"] else {}) for m in d["membres"]],
        "paiements": d["paiements"],
    }, jeton)
    p = r["projet"]

    # Bureau: the creator (Admin) holds both roles by default; hand them over.
    etat["etape"] = "nomination du bureau"
    bureau = p.get("bureau") or {}
    for role, ref in (("Responsable", plan["responsable"]), ("Tresorier", plan["tresorier"])):
        if ref is None:
            continue
        uid = ids[ref]
        if str(bureau.get(role[0].lower() + role[1:] + "Id", "")).lower() != str(uid).lower():
            appel(a.api, "PUT", f"/projets/{p['id']}/gouvernance/roles", {"role": role, "utilisateurId": uid}, jeton)
    etat["resultat"] = (p, r)


def rapport_interruption(e, etat, sortie):
    """What was written before the failure, and how to resume (no number, no password)."""
    lignes = [f"Import interrompu pendant : {etat['etape']}.", str(e), "État partiel :"]
    if etat["crees"] or etat["existants"] or sortie.exists():
        lignes.append(f"  - comptes : {pl(len(etat['crees']), 'créé')}"
                      + (f" ({', '.join(etat['crees'])})" if etat["crees"] else "")
                      + f", {pl(len(etat['existants']), 'existant')} ; accès écrits dans {sortie} (mode 600) : À GARDER,"
                      " c'est le seul endroit où figurent les mots de passe des comptes créés.")
    else:
        lignes.append("  - aucun compte créé, aucun fichier d'accès.")
    lignes.append(f"  - projet : {etat['projet']} (créé)" if etat["projet"] else "  - projet : non créé.")
    lignes.append("Reprise :")
    if etat["projet"] is None:
        lignes += ["  1. Corriger la cause ci-dessus.",
                   "  2. Relancer avec un NOUVEAU --sortie-acces : les comptes déjà créés seront notés « existant »,"
                   " leurs mots de passe restent dans le premier fichier (ou les réinitialiser depuis /admin/comptes)."]
    else:
        lignes += [f"  1. Le projet {etat['projet']} existe : une relance s'arrêtera sur son nom.",
                   "  2. Terminer à la main depuis l'espace Admin : vérifier l'ouverture, les participants et les paiements"
                   " importés (l'import est tout ou rien), puis nommer le responsable et le trésorier (gouvernance, rôles).",
                   "  3. Ou retirer ce projet incomplet en base, puis relancer avec un NOUVEAU --sortie-acces."]
    return "\n".join(lignes)


def resume_production(plan):
    avec, sans = len(plan["avec"]), len(plan["sans"])
    print(f"Mode production : {pl(avec, 'membre a un numéro', 'membres ont un numéro')} (un compte chacun), "
          f"{pl(sans, 'membre sans numéro', 'membres sans numéro')} (participant sans compte)")
    for m in plan["sans"]:
        print(f"  - sans compte : {m['reference']} {m['nom']}")
    print(f"Bureau : responsable {plan['responsable'] or 'Admin (créateur)'}, trésorier {plan['tresorier'] or 'Admin (créateur)'}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("classeur")
    ap.add_argument("--unite", type=float, default=1000)
    ap.add_argument("--api", default="http://localhost:5243/api/v1")
    ap.add_argument("--tel", default=None, help="compte qui importe (démo : +237670000002 ; obligatoire avec --telephones)")
    ap.add_argument("--mdp", default=None, help="mot de passe (démo : Demo2026! ; production : demandé ou TONTAPP_MDP)")
    ap.add_argument("--comptes", action="store_true")
    ap.add_argument("--membres", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--telephones", help="mode production : fichier « reference;telephone » (hors du dépôt)")
    ap.add_argument("--sortie-acces", help="mode production : fichier privé des accès créés (mode 600, hors du dépôt)")
    ap.add_argument("--responsable", help="mode production : référence du membre responsable (ex. M011)")
    ap.add_argument("--tresorier", help="mode production : référence du membre trésorier (ex. M011)")
    a = ap.parse_args(argv)
    production = a.telephones is not None
    if not production and (a.sortie_acces or a.responsable or a.tresorier):
        ap.error("--sortie-acces, --responsable et --tresorier vont avec --telephones (mode production)")
    if production and (a.comptes or a.membres):
        ap.error("--comptes et --membres sont des options du mode démo, pas de --telephones")
    if production and not a.tel:
        ap.error("--tel (numéro du compte Admin) est obligatoire avec --telephones")

    d = lire(a.classeur, a.unite, demo=not production)
    if a.membres:
        for m in d["membres"]:
            print(f"{m['telephone']}\t{m['nomCompte']}")
        return
    plan = preparer_production(d, a) if production else None
    attendu = sum(m["palier"] for m in d["membres"]) * d["nombreEcheances"]
    total = sum(p["montant"] for p in d["paiements"])
    fcfa = lambda v: f"{v:,.0f}".replace(",", " ") + " FCFA"
    print(f"{d['association']} : {pl(len(d['membres']), 'membre')}, paliers {' / '.join(fcfa(x) for x in d['paliers'])}, "
          f"{pl(d['nombreEcheances'], 'échéance')} depuis {d['debut']}, {pl(len(d['paiements']), 'paiement')} ({fcfa(total)}), "
          f"attendu total {fcfa(attendu)}")
    if production:
        resume_production(plan)
        jeton, admin_id = verifier_api(d, a)
        if a.dry_run:
            print("--dry-run : vérifications faites (fichiers, connexion Admin, nom du projet libre), rien n'a été écrit.")
        else:
            importer_production(d, plan, a, fcfa, attendu, jeton, admin_id)
        return
    if a.dry_run:
        return
    try:
        demo(d, a, fcfa, attendu)
    except EchecApi as e:
        sys.exit(str(e))


def demo(d, a, fcfa, attendu):
    jeton = appel(a.api, "POST", "/auth/login", {"telephone": a.tel or "+237670000002", "motDePasse": a.mdp or "Demo2026!"})["accessToken"]
    projet = appel(a.api, "POST", "/projets", {
        "nom": d["association"], "description": "Importé du classeur Excel de cotisations",
        "objectif": attendu, "paliers": d["paliers"], "periodicite": "Monthly",
        "dateDebut": d["debut"], "nombreEcheances": d["nombreEcheances"],
    }, jeton)
    appel(a.api, "POST", f"/projets/{projet['id']}/ouvrir", {}, jeton)
    r = appel(a.api, "POST", f"/projets/{projet['id']}/import", {
        "participants": [{k: m[k] for k in ("reference", "nom", "palier", "dateAdhesion", "sexe", "statut")}
                         | ({"telephone": m["telephone"]} if a.comptes else {}) for m in d["membres"]],
        "paiements": d["paiements"],
    }, jeton)
    p = r["projet"]
    print(f"Projet {p['id']} : {pl(r['participants'], 'participant')}, {pl(r['paiements'], 'paiement importé', 'paiements importés')}, "
          f"collecté {fcfa(p['totalCollecte'])} ({p['progression']} %), journal {'intègre' if p['journalValide'] else 'ALTÉRÉ'}")


if __name__ == "__main__":
    main()
