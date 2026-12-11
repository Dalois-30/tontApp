#!/usr/bin/env python3
"""
Check domain code coverage from Cobertura XML reports.
Exits with code 1 if coverage is below the threshold.

Usage: python3 scripts/check-domain-coverage.py [threshold]
  threshold: minimum coverage percentage (default: 70)
"""

import glob
import sys
import xml.etree.ElementTree as ET


def calculate_domain_coverage(report_pattern: str = "./coverage/**/coverage.cobertura.xml") -> float:
    """Couverture du domaine, toutes les campagnes de tests fusionnées.

    Chaque projet de tests produit son propre rapport, et chacun instrumente l'assemblage Domain :
    une ligne couverte par DomainUnitsTest apparaît non couverte dans le rapport d'ApiTests.
    Une ligne (fichier, numéro) compte donc une seule fois, couverte si un rapport au moins la couvre.
    """
    lignes: dict[tuple[str, str], bool] = {}

    for f in glob.glob(report_pattern, recursive=True):
        root = ET.parse(f).getroot()
        for package in root.findall(".//package"):
            if "Domain" not in package.get("name", ""):
                continue
            for cls in package.findall(".//class"):
                fichier = cls.get("filename", "")
                for line in cls.findall("./lines/line"):
                    cle = (fichier, line.get("number", ""))
                    lignes[cle] = lignes.get(cle, False) or int(line.get("hits", "0")) > 0

    if not lignes:
        return 0.0
    return sum(lignes.values()) / len(lignes) * 100


RAPPORT_FUSIONNE = "./coverage/report/Cobertura.xml"


def domain_coverage(rapport_fusionne: str = RAPPORT_FUSIONNE,
                    report_pattern: str = "./coverage/**/coverage.cobertura.xml") -> float:
    """Couverture du domaine : rapport fusionné de ReportGenerator s'il existe (il rapproche les
    chemins de fichiers des différents projets de tests), sinon fusion par ligne des rapports bruts."""
    if glob.glob(rapport_fusionne):
        return calculate_domain_coverage(rapport_fusionne)
    return calculate_domain_coverage(report_pattern)


def main() -> None:
    threshold = float(sys.argv[1]) if len(sys.argv) > 1 else 70.0
    coverage = domain_coverage()
    print(f"Domain coverage: {coverage:.1f}%")

    if coverage < threshold:
        print(f"FAIL: Domain coverage {coverage:.1f}% is below {threshold:.0f}% threshold")
        sys.exit(1)
    else:
        print(f"PASS: Domain coverage {coverage:.1f}% meets {threshold:.0f}% threshold")


if __name__ == "__main__":
    main()
