"""Tests de scripts/check-domain-coverage.py (fusion des rapports Cobertura par ligne)."""

import importlib.util
import pathlib

_chemin = pathlib.Path(__file__).with_name("check-domain-coverage.py")
_spec = importlib.util.spec_from_file_location("check_domain_coverage", _chemin)
module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(module)


def rapport(dossier, nom, paquet, lignes):
    """lignes : liste de (fichier, numéro, hits)."""
    classes = {}
    for fichier, numero, hits in lignes:
        classes.setdefault(fichier, []).append(f'<line number="{numero}" hits="{hits}" branch="false"/>')
    xml_classes = "".join(
        f'<class name="C" filename="{f}"><methods/><lines>{"".join(l)}</lines></class>' for f, l in classes.items()
    )
    d = dossier / nom
    d.mkdir(parents=True)
    (d / "coverage.cobertura.xml").write_text(
        f'<coverage><packages><package name="{paquet}"><classes>{xml_classes}</classes></package></packages></coverage>'
    )


def couverture(dossier):
    return module.calculate_domain_coverage(str(dossier / "**" / "coverage.cobertura.xml"))


def test_ligne_couverte_dans_un_seul_rapport_compte_une_fois_couverte(tmp_path):
    rapport(tmp_path, "unitaires", "Domain", [("a.cs", 1, 3), ("a.cs", 2, 1)])
    rapport(tmp_path, "api", "Domain", [("a.cs", 1, 0), ("a.cs", 2, 0)])
    assert couverture(tmp_path) == 100.0


def test_lignes_non_couvertes_partout(tmp_path):
    rapport(tmp_path, "unitaires", "Domain", [("a.cs", 1, 1), ("b.cs", 1, 0)])
    rapport(tmp_path, "api", "Domain", [("b.cs", 1, 0)])
    assert couverture(tmp_path) == 50.0


def test_meme_numero_dans_deux_fichiers_distincts(tmp_path):
    rapport(tmp_path, "unitaires", "Domain", [("a.cs", 1, 1), ("b.cs", 1, 0)])
    assert couverture(tmp_path) == 50.0


def test_autres_assemblages_ignores(tmp_path):
    rapport(tmp_path, "api", "Api", [("x.cs", 1, 0)])
    rapport(tmp_path, "unitaires", "Domain", [("a.cs", 1, 1)])
    assert couverture(tmp_path) == 100.0


def test_aucun_rapport(tmp_path):
    assert couverture(tmp_path) == 0.0


def test_rapport_fusionne_prioritaire(tmp_path):
    rapport(tmp_path, "unitaires", "Domain", [("a.cs", 1, 0), ("a.cs", 2, 0)])
    (tmp_path / "report").mkdir()
    (tmp_path / "report" / "Cobertura.xml").write_text(
        '<coverage><packages><package name="Domain"><classes><class name="C" filename="a.cs"><lines>'
        '<line number="1" hits="1"/><line number="2" hits="0"/></lines></class></classes></package></packages></coverage>'
    )
    assert module.domain_coverage(str(tmp_path / "report" / "Cobertura.xml"),
                                  str(tmp_path / "**" / "coverage.cobertura.xml")) == 50.0


def test_sans_rapport_fusionne_repli_sur_les_rapports_bruts(tmp_path):
    rapport(tmp_path, "unitaires", "Domain", [("a.cs", 1, 1)])
    assert module.domain_coverage(str(tmp_path / "absent.xml"),
                                  str(tmp_path / "**" / "coverage.cobertura.xml")) == 100.0
