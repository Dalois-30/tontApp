import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  setItemAsync: vi.fn(async () => undefined),
  getItemAsync: vi.fn(async () => null),
  deleteItemAsync: vi.fn(async () => undefined),
}));

const { useAuthStore } = await import('./authStore');
const { default: apiClient } = await import('../services/apiClient');

/** Unsigned JWT with the given claims (base64url, UTF-8). */
const jeton = (claims: Record<string, unknown>) => {
  const b64 = (o: unknown) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.signature`;
};
const user = { id: 'u', telephone: '+237670000003', nom: 'Esther' };
const provisoire = jeton({ sub: 'u', mdp_a_changer: 'true' });
const definitif = jeton({ sub: 'u' });
const drapeau = () => useAuthStore.getState().doitChangerMotDePasse;

beforeEach(() => useAuthStore.getState().clearAuth());

describe('drapeau « mot de passe à changer » du store', () => {
  it('setAuth avec un jeton provisoire : levé', () => {
    useAuthStore.getState().setAuth(user, provisoire, 'r');
    expect(drapeau()).toBe(true);
  });
  it('setAuth avec un jeton définitif : baissé', () => {
    useAuthStore.getState().setAuth(user, provisoire, 'r');
    useAuthStore.getState().setAuth(user, definitif, 'r');
    expect(drapeau()).toBe(false);
  });
  it('exigé par l’API puis nouvelle session définitive : baissé', () => {
    useAuthStore.getState().setAuth(user, definitif, 'r');
    useAuthStore.getState().exigerChangementMotDePasse();
    expect(drapeau()).toBe(true);
    useAuthStore.getState().setAuth(user, definitif, 'r2');
    expect(drapeau()).toBe(false);
  });
  it('clearAuth : baissé', () => {
    useAuthStore.getState().setAuth(user, provisoire, 'r');
    useAuthStore.getState().clearAuth();
    expect(drapeau()).toBe(false);
  });
});

describe('apiClient', () => {
  /** A request whose server answers `status` with `data`, without network. */
  const appel = (status: number, data: unknown) =>
    apiClient.get('/x', {
      adapter: async (config: InternalAxiosRequestConfig) => {
        throw new AxiosError('refus', 'ERR_BAD_REQUEST', config, null, {
          status, statusText: '', data, headers: {}, config: { ...config, headers: new AxiosHeaders() },
        });
      },
    });

  it('un 403 MOT_DE_PASSE_A_CHANGER lève le drapeau', async () => {
    useAuthStore.getState().setAuth(user, definitif, 'r');
    await expect(appel(403, { error: 'x', code: 'MOT_DE_PASSE_A_CHANGER' })).rejects.toBeInstanceOf(AxiosError);
    expect(drapeau()).toBe(true);
  });
  it('un autre 403 ne le lève pas', async () => {
    useAuthStore.getState().setAuth(user, definitif, 'r');
    await expect(appel(403, { error: 'interdit' })).rejects.toBeInstanceOf(AxiosError);
    expect(drapeau()).toBe(false);
  });
});
