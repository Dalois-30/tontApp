"""Tests of scripts/import_classeur.py, production mode: fake workbook, fake phone file, simulated API.

Run: python3 -m pytest scripts/test_import_classeur.py
No real data: every name and number here is made up.
"""
import datetime as dt
import importlib.util
import stat
import uuid
from pathlib import Path

import openpyxl
import pytest

_spec = importlib.util.spec_from_file_location("import_classeur", Path(__file__).with_name("import_classeur.py"))
ic = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ic)

ADMIN_TEL = "+237699000005"
MEMBRES = [  # ref, nom, prenom, palier
    ("M001", "ALPHA", "Anne", 10),
    ("M002", "BETA", "Bruno", 15),
    ("M003", "GAMMA", "Carine", 10),
    ("M004", "DELTA", "Didier", 15),
    ("M005", "EPSILON", "Eric", 10),
]


def classeur(dossier, nom="Association Factice"):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "PARAMETRES"
    ws.append(["Association", nom])
    ws.append([1, 10])
    ws.append([2, 15])
    m = wb.create_sheet("MEMBRES")
    m.append(["ID", "Nom", "Prénom", "Sexe", "Telephone", "X", "Adhésion", "Palier", "Y", "Statut"])
    for ref, n, p, palier in MEMBRES:
        m.append([ref, n, p, "M", None, None, dt.datetime(2024, 1, 1), palier, None, "Actif"])
    c = wb.create_sheet("COTISATIONS_2025")
    c.append(["Cotisations 2025"])
    c.append([])
    c.append(["N°", "Membre", "Janv", None, None, "Fevr", None, None])
    c.append([None, None, "Montant", "Moyen", "Date", "Montant", "Moyen", "Date"])
    for i, (ref, n, p, palier) in enumerate(MEMBRES, 1):
        c.append([i, f"{n} {p}", palier, "OM", dt.datetime(2025, 1, 10), palier if i % 2 else None, "MoMo", None])
    c.append([None, "TOTAL"])
    path = dossier / "factice.xlsx"
    wb.save(path)
    return path


def telephones(dossier, lignes):
    path = dossier / "telephones.csv"
    path.write_text("reference;telephone\n" + "\n".join(lignes) + "\n", encoding="utf-8")
    return path


TELS_OK = ["M001;699000001", "M002;6 99 00 00 02", "M003;+237699000003", "# M004 n'a pas donné de numéro", "M005;699000005"]


class FakeApi:
    """Simulated API: records every call; accounts keyed by phone, projects by name."""

    def __init__(self, projets_existants=(), comptes_existants=(), pannes=None, code_creation=201):
        self.appels = []
        self.admin_id = str(uuid.uuid4())
        self.comptes = {ADMIN_TEL: {"id": self.admin_id, "nom": "Admin", "telephone": ADMIN_TEL, "role": "Admin"}}
        for tel in comptes_existants:
            self.comptes[tel] = {"id": str(uuid.uuid4()), "nom": "Existant", "telephone": tel, "role": "Membre"}
        self.pannes = pannes or {}  # (methode, chemin, n-th call) -> (status, body)
        self.code_creation = code_creation
        self.cache_recherche = False
        self.projets = [{"id": str(uuid.uuid4()), "nom": n} for n in projets_existants]
        self.bureau = None
        self.import_corps = None

    def ecritures(self):
        return [c for c in self.appels if c[0] != "GET" and c[1] != "/auth/login"]

    def __call__(self, api, methode, chemin, corps=None, jeton=None):
        self.appels.append((methode, chemin, corps))
        n = sum(1 for c in self.appels if c[:2] == (methode, chemin))
        if (methode, chemin, n) in self.pannes:
            return self.pannes[(methode, chemin, n)]
        if chemin == "/auth/login":
            return 200, {"accessToken": "jeton", "utilisateurId": self.admin_id}
        if methode == "GET" and chemin == "/projets":
            return 200, self.projets
        if methode == "POST" and chemin == "/admin/utilisateurs":
            if corps["telephone"] in self.comptes:
                return 409, {"error": "existe déjà"}
            self.comptes[corps["telephone"]] = {"id": str(uuid.uuid4()), "nom": corps["nom"], "telephone": corps["telephone"],
                                                "motDePasse": corps["motDePasse"], "role": corps["role"]}
            return self.code_creation, {"id": self.comptes[corps["telephone"]]["id"]}
        if methode == "GET" and chemin.startswith("/admin/utilisateurs?"):
            return 200, {"items": [] if self.cache_recherche else [dict(u) for u in self.comptes.values()]}
        if methode == "PUT" and chemin.startswith("/admin/utilisateurs/") and chemin.endswith("/role"):
            compte = next(u for u in self.comptes.values() if u["id"] == chemin.split("/")[3])
            compte["role"] = corps["nouveauRole"]
            return 204, {}
        if methode == "POST" and chemin == "/projets":
            self.projets.append({"id": str(uuid.uuid4()), "nom": corps["nom"]})
            self.bureau = {"responsableId": self.admin_id, "tresorierId": self.admin_id}
            return 201, {"id": self.projets[-1]["id"]}
        if chemin.endswith("/ouvrir"):
            return 200, {}
        if chemin.endswith("/import"):
            self.import_corps = corps
            for x in corps["participants"]:
                if "telephone" in x and x["telephone"] not in self.comptes:
                    return 400, {"error": "No account"}
            return 200, {"participants": len(corps["participants"]), "paiements": len(corps["paiements"]), "projet": {
                "id": self.projets[-1]["id"], "totalCollecte": sum(p["montant"] for p in corps["paiements"]),
                "progression": 10, "journalValide": True, "bureau": dict(self.bureau)}}
        if chemin.endswith("/gouvernance/roles"):
            cle = "responsableId" if corps["role"] == "Responsable" else "tresorierId"
            if self.bureau[cle] == corps["utilisateurId"]:
                return 400, {"error": "This person already holds this role."}
            self.bureau[cle] = corps["utilisateurId"]
            return 200, {}
        raise AssertionError(f"appel inattendu {methode} {chemin}")


@pytest.fixture
def api(monkeypatch):
    fake = FakeApi()
    monkeypatch.setattr(ic, "requete", fake)
    return fake


def lancer(tmp_path, tels=TELS_OK, extra=(), sortie=True):
    args = [str(classeur(tmp_path)), "--telephones", str(telephones(tmp_path, tels)), "--tel", ADMIN_TEL, "--mdp", "Admin2026!x"]
    if sortie:
        args += ["--sortie-acces", str(tmp_path / "acces.csv")]
    ic.main(args + list(extra))


def lire_acces(tmp_path):
    lignes = (tmp_path / "acces.csv").read_text(encoding="utf-8").splitlines()
    assert lignes[0] == "reference;nom;telephone;mot_de_passe"
    return {l.split(";")[0]: l.split(";") for l in lignes[1:]}


# ── Import complet ──────────────────────────────────────────────────

def test_import_complet(tmp_path, api, capsys):
    lancer(tmp_path, extra=["--responsable", "M002", "--tresorier", "M002"])
    sortie = capsys.readouterr().out

    # Accounts: 4 numbers, the Admin's (M005) reused without a POST nor a password.
    crees = [c for c in api.appels if c[:2] == ("POST", "/admin/utilisateurs")]
    assert [c[2]["telephone"] for c in crees] == ["+237699000001", "+237699000002", "+237699000003"]
    assert {c[2]["telephone"]: c[2]["role"] for c in crees}["+237699000002"] == "Gestionnaire"
    acces = lire_acces(tmp_path)
    assert set(acces) == {"M001", "M002", "M003", "M005"}
    assert acces["M005"][3] == "existant"
    assert acces["M002"][1] == "Bruno BETA" and acces["M002"][2] == "+237699000002"
    assert acces["M001"][3] == api.comptes["+237699000001"]["motDePasse"]
    assert stat.S_IMODE((tmp_path / "acces.csv").stat().st_mode) == 0o600

    # Import: 5 participants, 4 linked to an account, payments from the workbook.
    parts = {p["reference"]: p for p in api.import_corps["participants"]}
    assert len(parts) == 5 and "telephone" not in parts["M004"]
    assert parts["M003"]["telephone"] == "+237699000003"
    assert len(api.import_corps["paiements"]) == 5 + 3

    # Bureau: M002 responsable and treasurer.
    m002 = api.comptes["+237699000002"]["id"]
    assert api.bureau == {"responsableId": m002, "tresorierId": m002}

    # Nothing sensitive on stdout.
    for tel in api.comptes:
        assert tel not in sortie and tel[4:] not in sortie
    for c in api.comptes.values():
        if "motDePasse" in c:
            assert c["motDePasse"] not in sortie
    assert "1 existant (M005)" in sortie and "3 créés" in sortie and "1 participant sans compte" in sortie
    assert "5 participants, 8 paiements importés" in sortie


def test_membre_sans_numero_liste_dans_le_resume(tmp_path, api, capsys):
    lancer(tmp_path)
    sortie = capsys.readouterr().out
    assert "sans compte : M004 DELTA Didier" in sortie
    assert "1 participant sans compte" in sortie
    assert not any(c[2]["telephone"] == "+237699000004" for c in api.appels if c[1] == "/admin/utilisateurs")
    assert not any("/gouvernance/roles" in c[1] for c in api.appels)  # no --responsable: Admin keeps the bureau


def test_compte_existant_reutilise_sans_mot_de_passe(tmp_path, monkeypatch, capsys):
    api = FakeApi(comptes_existants=["+237699000002"])
    monkeypatch.setattr(ic, "requete", api)
    lancer(tmp_path, extra=["--responsable", "M002", "--tresorier", "M001"])
    acces = lire_acces(tmp_path)
    assert acces["M002"][3] == "existant"
    # The existing account's id is found through the admin search to name it responsable.
    assert api.bureau["responsableId"] == api.comptes["+237699000002"]["id"]
    assert api.bureau["tresorierId"] == api.comptes["+237699000001"]["id"]
    # Both bureau accounts get the platform role Gestionnaire, the existing one through PUT .../role.
    assert api.comptes["+237699000002"]["role"] == "Gestionnaire" and api.comptes["+237699000001"]["role"] == "Gestionnaire"
    assert api.comptes["+237699000003"]["role"] == "Membre"
    ordre = [c[:2] for c in api.appels]
    assert ordre.index(("PUT", f"/admin/utilisateurs/{api.comptes['+237699000002']['id']}/role")) < ordre.index(("POST", "/projets"))


# ── Relance ─────────────────────────────────────────────────────────

def test_relance_projet_homonyme_arrete_avant_ecriture(tmp_path, monkeypatch):
    api = FakeApi(projets_existants=["  association factice "])
    monkeypatch.setattr(ic, "requete", api)
    with pytest.raises(SystemExit, match="existe déjà"):
        lancer(tmp_path)
    assert api.ecritures() == []
    assert not (tmp_path / "acces.csv").exists()


# ── Fichier invalide ────────────────────────────────────────────────

@pytest.mark.parametrize("lignes, attendu", [
    (["M001;699000001", "M099;699000009"], "ligne 3 : référence inconnue"),
    (["M001;69900001"], "ligne 2 : numéro invalide pour M001"),
    (["M001;699000001", "M001;699000002"], "ligne 3 : référence M001 en double"),
    (["M001;699000001", "M002;+237 699 000 001"], "ligne 3 : numéro de M002 identique à celui de M001"),
    (["M001"], "ligne 2 : format attendu"),
])
def test_fichier_invalide_arrete_avant_ecriture(tmp_path, api, capsys, lignes, attendu):
    with pytest.raises(SystemExit) as e:
        lancer(tmp_path, tels=lignes)
    assert attendu in str(e.value)
    assert "699000" not in str(e.value)  # the line is cited, never the number
    assert api.appels == []
    assert not (tmp_path / "acces.csv").exists()


# ── Responsable inconnu ─────────────────────────────────────────────

@pytest.mark.parametrize("option, ref, attendu", [
    ("--responsable", "M099", "--responsable M099 : référence inconnue"),
    ("--tresorier", "M004", "--tresorier M004 : ce membre n'a pas de numéro"),
])
def test_responsable_inconnu_ou_sans_compte(tmp_path, api, option, ref, attendu):
    with pytest.raises(SystemExit) as e:
        lancer(tmp_path, extra=[option, ref])
    assert attendu in str(e.value)
    assert api.appels == []


# ── Garde-fous ──────────────────────────────────────────────────────

def test_dry_run_n_ecrit_rien(tmp_path, api, capsys):
    lancer(tmp_path, extra=["--dry-run", "--responsable", "M002", "--tresorier", "M002"])
    sortie = capsys.readouterr().out
    assert api.ecritures() == []
    # Read-only API checks still run: login, Admin role, free project name.
    assert [c[:2] for c in api.appels] == [("POST", "/auth/login"), ("GET", "/admin/utilisateurs?pageSize=1"), ("GET", "/projets")]
    assert not (tmp_path / "acces.csv").exists()
    assert "4 membres ont un numéro" in sortie and "1 membre sans numéro" in sortie
    assert "sans compte : M004" in sortie and "rien n'a été écrit" in sortie
    assert "699000" not in sortie


def test_sortie_acces_obligatoire_hors_depot_et_jamais_ecrasee(tmp_path, api):
    with pytest.raises(SystemExit, match="--sortie-acces est obligatoire"):
        lancer(tmp_path, sortie=False)
    with pytest.raises(SystemExit, match="hors du dépôt"):
        lancer(tmp_path, extra=["--sortie-acces", str(ic.DEPOT / "scripts" / "acces.csv")])
    (tmp_path / "acces.csv").write_text("ancien")
    with pytest.raises(SystemExit, match="jamais écrasé"):
        lancer(tmp_path)
    assert (tmp_path / "acces.csv").read_text() == "ancien"
    assert api.appels == []


def test_mot_de_passe_provisoire_conforme():
    vus = set()
    for _ in range(300):
        m = ic.mot_de_passe_provisoire()
        assert len(m) >= 10
        assert any(c.isupper() for c in m) and any(c.islower() for c in m) and any(c.isdigit() for c in m)
        assert not set(m) & set("0O1lI")
        vus.add(m)
    assert len(vus) == 300


@pytest.mark.parametrize("brut, attendu", [
    ("699000001", "+237699000001"), ("6 99 00 00 01", "+237699000001"), ("+237 699-000-001", "+237699000001"),
    ("00237699000001", "+237699000001"), ("222000001", "+237222000001"),
    ("69900001", None), ("6990000011", None), ("599000001", None), ("6990000O1", None), ("", None),
])
def test_normalisation(brut, attendu):
    assert ic.normaliser(brut) == attendu


def test_mode_demo_inchange(tmp_path, capsys):
    # Without --telephones the demo numbers are still derived from the IDs.
    d = ic.lire(classeur(tmp_path), 1000)
    assert [m["telephone"] for m in d["membres"]][:2] == ["+237690000001", "+237690000002"]
    assert all(m["telephone"] is None for m in ic.lire(classeur(tmp_path), 1000, demo=False)["membres"])
    with pytest.raises(SystemExit):
        ic.main([str(classeur(tmp_path)), "--responsable", "M001"])


# ── Review additions ────────────────────────────────────────────────

def test_mode_demo_comptes(tmp_path, monkeypatch, capsys):
    api = FakeApi()
    monkeypatch.setattr(ic, "requete", api)
    for tel in [f"+2376900000{i:02d}" for i in range(1, 6)]:
        api.comptes[tel] = {"id": str(uuid.uuid4()), "telephone": tel}
    ic.main([str(classeur(tmp_path)), "--comptes"])
    login = api.appels[0]
    assert login[1] == "/auth/login" and login[2] == {"telephone": "+237670000002", "motDePasse": "Demo2026!"}
    assert [p["telephone"] for p in api.import_corps["participants"]] == [f"+2376900000{i:02d}" for i in range(1, 6)]
    assert not any(c[1].startswith("/admin") for c in api.appels)


def test_responsable_est_l_admin(tmp_path, api, capsys):
    lancer(tmp_path, extra=["--responsable", "M005", "--tresorier", "M002"])
    roles = [c[2] for c in api.appels if c[1].endswith("/gouvernance/roles")]
    assert roles == [{"role": "Tresorier", "utilisateurId": api.comptes["+237699000002"]["id"]}]
    assert api.bureau["responsableId"] == api.admin_id
    assert not any(c[1] == f"/admin/utilisateurs/{api.admin_id}/role" for c in api.appels)
    assert "Accès écrits" in capsys.readouterr().out


def test_compte_du_bureau_introuvable_arrete_avant_le_projet(tmp_path, monkeypatch):
    api = FakeApi(comptes_existants=["+237699000002"])
    api.cache_recherche = True
    monkeypatch.setattr(ic, "requete", api)
    with pytest.raises(SystemExit) as e:
        lancer(tmp_path, extra=["--responsable", "M002"])
    assert "arrêt avant la création du projet" in str(e.value) and "projet : non créé" in str(e.value)
    assert not any(c[:2] == ("POST", "/projets") for c in api.appels)


def test_panne_pendant_les_comptes_rapporte_l_etat_partiel(tmp_path, monkeypatch, capsys):
    api = FakeApi(pannes={("POST", "/admin/utilisateurs", 2): (500, {"error": "boom pour +237 699 000 002"})})
    monkeypatch.setattr(ic, "requete", api)
    with pytest.raises(SystemExit) as e:
        lancer(tmp_path)
    msg = str(e.value)
    assert "création des comptes" in msg and "1 créé (M001)" in msg and "projet : non créé" in msg
    assert "NOUVEAU --sortie-acces" in msg and "699" not in msg and "***" in msg
    assert set(lire_acces(tmp_path)) == {"M001"}
    assert not any(c[:2] == ("POST", "/projets") for c in api.appels)


def test_panne_apres_le_projet_rapporte_le_projet(tmp_path, monkeypatch):
    api = FakeApi()
    orig = api.__call__

    def panne(apiu, methode, chemin, corps=None, jeton=None):
        if chemin.endswith("/import"):
            api.appels.append((methode, chemin, corps))
            return 0, {"error": "API injoignable (timed out)"}
        return orig(apiu, methode, chemin, corps, jeton)
    monkeypatch.setattr(ic, "requete", panne)
    with pytest.raises(SystemExit) as e:
        lancer(tmp_path)
    msg = str(e.value)
    assert "Erreur réseau" in msg and "import des participants" in msg
    assert f"projet : {api.projets[-1]['id']} (créé)" in msg and "relance s'arrêtera" in msg


def test_creation_2xx_autre_que_201_est_une_creation(tmp_path, monkeypatch):
    api = FakeApi(code_creation=200)
    monkeypatch.setattr(ic, "requete", api)
    lancer(tmp_path)
    assert lire_acces(tmp_path)["M001"][3] == api.comptes["+237699000001"]["motDePasse"]


def test_appel_erreurs_propres(monkeypatch):
    monkeypatch.setattr(ic, "requete", lambda *a, **k: (502, ["pas", "un", "objet"]))
    with pytest.raises(ic.EchecApi, match="Erreur 502"):
        ic.appel("http://x", "GET", "/projets")
    monkeypatch.setattr(ic, "requete", lambda *a, **k: (400, {"error": "numéro 699000001 inconnu"}))
    with pytest.raises(ic.EchecApi) as e:
        ic.appel("http://x", "GET", "/projets")
    assert "699000001" not in str(e.value) and "***" in str(e.value)


def test_requete_api_injoignable():
    code, corps = ic.requete("http://127.0.0.1:9", "GET", "/projets")
    assert code == 0 and "injoignable" in corps["error"]


def test_tel_obligatoire_en_production(tmp_path, api):
    with pytest.raises(SystemExit):
        ic.main([str(classeur(tmp_path)), "--telephones", str(telephones(tmp_path, TELS_OK)), "--dry-run"])
    assert api.appels == []


def test_telephones_dans_le_depot_refuse(tmp_path, api):
    with pytest.raises(SystemExit, match="--telephones doit être hors du dépôt"):
        ic.main([str(classeur(tmp_path)), "--telephones", str(ic.DEPOT / "telephones.csv"), "--tel", ADMIN_TEL, "--dry-run"])
    assert api.appels == []


def test_entete_apres_un_commentaire_et_fichiers_illisibles(tmp_path):
    f = tmp_path / "t.csv"
    f.write_text("# fiche papier\n\nreference;telephone\nM001;699000001\n", encoding="utf-8")
    assert ic.lire_telephones(f, ["M001"]) == ({"M001": "+237699000001"}, [])
    f.write_bytes("# fiche \xe9t\xe9\nM001;699000001\n".encode("cp1252"))
    assert ic.lire_telephones(f, ["M001"]) == ({"M001": "+237699000001"}, [])
    _, erreurs = ic.lire_telephones(tmp_path, ["M001"])  # a directory: unreadable
    assert erreurs and "illisible" in erreurs[0]


def test_pluriel():
    assert [ic.pl(n, "membre") for n in (0, 1, 2)] == ["0 membre", "1 membre", "2 membres"]
