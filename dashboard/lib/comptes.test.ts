import { describe, expect, it } from "vitest";
import {
  accesApresCreation, actionAutorisee, corpsCreation, erreurCreation, erreurReinitialisation, libelleRole, messageErreur,
  normaliserTelephone, requeteListe, sessionTerminee,
} from "./comptes";

const sp = (q: string) => new URLSearchParams(q);

describe("requeteListe", () => {
  it("valeurs par défaut", () => {
    expect(requeteListe(sp(""))).toBe("page=1&pageSize=20");
  });
  it("recherche nettoyée et encodée", () => {
    expect(requeteListe(sp("recherche=%20Awa%20%26%20Co%20&page=3"))).toBe("page=3&pageSize=20&recherche=Awa%20%26%20Co");
  });
  it("recherche bornée à 100 caractères", () => {
    expect(requeteListe(sp(`recherche=${"a".repeat(150)}`))).toBe(`page=1&pageSize=20&recherche=${"a".repeat(100)}`);
  });
  it("page et taille invalides ou trop grandes", () => {
    expect(requeteListe(sp("page=-2&pageSize=5000"))).toBe("page=1&pageSize=100");
    expect(requeteListe(sp("page=abc&pageSize=0"))).toBe("page=1&pageSize=20");
  });
});

describe("actionAutorisee", () => {
  it("action connue avec sa méthode seulement", () => {
    expect(actionAutorisee("reinitialiser-mot-de-passe", "POST")).toBe(true);
    expect(actionAutorisee("actif", "PUT")).toBe(true);
    expect(actionAutorisee("role", "PUT")).toBe(true);
    expect(actionAutorisee("actif", "POST")).toBe(false);
    expect(actionAutorisee("supprimer", "POST")).toBe(false);
    expect(actionAutorisee("toString", "PUT")).toBe(false);
  });
});

describe("normaliserTelephone", () => {
  it("numéro local camerounais complété en +237", () => {
    expect(normaliserTelephone("6 70 00 00 01")).toBe("+237670000001");
    expect(normaliserTelephone("670-00-00-01")).toBe("+237670000001");
    expect(normaliserTelephone("237670000001")).toBe("+237670000001");
    expect(normaliserTelephone("00237 670000001")).toBe("+237670000001");
  });
  it("numéro international gardé", () => {
    expect(normaliserTelephone("+33 6 12 34 56 78")).toBe("+33612345678");
  });
  it("saisie invalide : null", () => {
    for (const v of ["", "abc", "12", "+0123456789", "6700"]) expect(normaliserTelephone(v), v).toBeNull();
  });
});

describe("erreurCreation", () => {
  const ok = { nom: "Awa", telephone: "670000001", motDePasse: "", role: "Membre" };
  it("formulaire valide (mot de passe vide : généré)", () => {
    expect(erreurCreation(ok)).toBeNull();
    expect(erreurCreation({ ...ok, motDePasse: "Provisoire1" })).toBeNull();
  });
  it("chaque erreur en français", () => {
    expect(erreurCreation({ ...ok, nom: "  " })).toMatch(/nom/);
    expect(erreurCreation({ ...ok, nom: "x".repeat(101) })).toMatch(/100 caractères/);
    expect(erreurCreation({ ...ok, telephone: "12" })).toMatch(/téléphone/i);
    expect(erreurCreation({ ...ok, role: "Chef" })).toMatch(/Rôle inconnu/);
    expect(erreurCreation({ ...ok, motDePasse: "abc" })).toMatch(/8 caractères/);
  });
});

describe("erreurReinitialisation", () => {
  it("vide accepté (généré par l’API), sinon les règles", () => {
    expect(erreurReinitialisation("")).toBeNull();
    expect(erreurReinitialisation("Remise2026x")).toBeNull();
    expect(erreurReinitialisation("remise2026")).toMatch(/majuscule/);
  });
});

describe("création : corps envoyé et mot de passe affiché", () => {
  const form = { nom: "  Awa Traore ", telephone: "6 70 00 00 01", motDePasse: "", role: "Membre" };

  it("sans mot de passe : aucun envoyé, celui généré par l’API est affiché", () => {
    const corps = corpsCreation(form);
    expect(corps).toEqual({ telephone: "+237670000001", nom: "Awa Traore", role: "Membre" });
    expect(accesApresCreation(corps, { id: "x", motDePasse: "Kp7mWq2rTz9a" }))
      .toEqual({ nom: "Awa Traore", telephone: "+237670000001", motDePasse: "Kp7mWq2rTz9a", quoi: "creation" });
  });

  it("mot de passe saisi : envoyé, et c’est lui qui est affiché (l’API ne le renvoie pas)", () => {
    const corps = corpsCreation({ ...form, motDePasse: "Provisoire2026" });
    expect(corps.motDePasse).toBe("Provisoire2026");
    expect(accesApresCreation(corps, { id: "x" })?.motDePasse).toBe("Provisoire2026");
  });

  it("aucun mot de passe connu : rien à afficher", () => {
    expect(accesApresCreation(corpsCreation(form), { id: "x" })).toBeNull();
    expect(accesApresCreation(corpsCreation(form), null)).toBeNull();
    expect(accesApresCreation(corpsCreation(form), { motDePasse: 12 })).toBeNull();
  });
});

describe("sessionTerminee", () => {
  it("401 seulement", () => {
    expect(sessionTerminee(401)).toBe(true);
    expect(sessionTerminee(403)).toBe(false);
  });
});

describe("libellés et messages", () => {
  it("rôles en français", () => {
    expect(libelleRole("Admin")).toBe("Administrateur");
    expect(libelleRole("Membre")).toBe("Membre");
  });
  it("message d’erreur selon le statut", () => {
    expect(messageErreur(400, { error: "Impossible : c'est le dernier administrateur actif de la plateforme." })).toMatch(/dernier administrateur/);
    expect(messageErreur(401, {})).toMatch(/Reconnectez-vous/);
    expect(messageErreur(404, {})).toMatch(/n'existe plus/);
    expect(messageErreur(409, { error: "Un utilisateur avec ce numéro de téléphone existe déjà." })).toMatch(/existe déjà/);
    expect(messageErreur(0, null)).toMatch(/serveur/);
  });
});
