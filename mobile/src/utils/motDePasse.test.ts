import { describe, expect, it } from 'vitest';
import {
  claimsDuJeton,
  doitChangerMotDePasse,
  erreurMotDePasse,
  erreursFormulaire,
  estRefusMotDePasseAChanger,
} from './motDePasse';

/** Unsigned JWT with the given claims (base64url, UTF-8). */
const jeton = (claims: Record<string, unknown>) => {
  const b64 = (o: unknown) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.signature`;
};

describe('règles du mot de passe (comme l’API)', () => {
  it.each([
    ['abc', 'au moins 8 caractères'],
    ['sansmajuscule1', 'une majuscule'],
    ['SANSMINUSCULE1', 'une minuscule'],
    ['SansChiffre', 'un chiffre'],
  ])('« %s » refusé : %s', (mdp, attendu) => {
    expect(erreurMotDePasse(mdp)).toContain(attendu);
  });
  it('mot de passe conforme accepté', () => expect(erreurMotDePasse('Lumiere2026')).toBeNull());
});

describe('écran de changement du mot de passe', () => {
  const ok = { ancien: 'Provisoire1', nouveau: 'Lumiere2026', confirmation: 'Lumiere2026' };
  it('complet et conforme : aucune erreur', () => expect(erreursFormulaire(ok)).toEqual({}));
  it('mot de passe actuel manquant', () => expect(erreursFormulaire({ ...ok, ancien: '' }).ancien).toBeDefined());
  it('nouveau faible', () =>
    expect(erreursFormulaire({ ...ok, nouveau: 'abc', confirmation: 'abc' }).nouveau).toContain('8 caractères'));
  it('nouveau identique au provisoire', () =>
    expect(erreursFormulaire({ ancien: 'Lumiere2026', nouveau: 'Lumiere2026', confirmation: 'Lumiere2026' }).nouveau)
      .toContain('différent'));
  it('confirmation différente', () =>
    expect(erreursFormulaire({ ...ok, confirmation: 'Lumiere2027' }).confirmation).toContain('confirmation'));
});

describe('mot de passe provisoire', () => {
  it('drapeau lu dans le jeton', () => {
    expect(doitChangerMotDePasse(jeton({ sub: 'u', mdp_a_changer: 'true' }))).toBe(true);
    expect(doitChangerMotDePasse(jeton({ sub: 'u' }))).toBe(false);
    expect(doitChangerMotDePasse(null)).toBe(false);
    expect(doitChangerMotDePasse('pas-un-jeton')).toBe(false);
  });
  it('claims UTF-8 lus', () => expect(claimsDuJeton(jeton({ nom: 'Chloé Fotso' })).nom).toBe('Chloé Fotso'));
  it('refus de l’API reconnu (403 MOT_DE_PASSE_A_CHANGER) et lui seul', () => {
    expect(estRefusMotDePasseAChanger(403, { error: 'x', code: 'MOT_DE_PASSE_A_CHANGER' })).toBe(true);
    expect(estRefusMotDePasseAChanger(403, { error: 'interdit' })).toBe(false);
    expect(estRefusMotDePasseAChanger(401, { code: 'MOT_DE_PASSE_A_CHANGER' })).toBe(false);
    expect(estRefusMotDePasseAChanger(403, undefined)).toBe(false);
  });
});
