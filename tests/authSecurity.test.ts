import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CloudAuthError,
  cloudLinkAccountEmail,
  cloudLoginAccount,
} from '../electron/auth/cloudAuth';
import { LocalVault } from '../electron/auth/localVault';

describe('Tenkaichi Owner-Encrypted LocalVault Security', () => {
  test('registers account, encrypts vault on disk without plaintext password, and authenticates', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-vault-'));
    try {
      const vault = new LocalVault(tmp);

      expect(() => vault.register('GokuBR', '123')).toThrow('mínimo 6');
      expect(() => vault.register('x', 'Senha123')).toThrow();

      const reg = vault.register('GokuBR', 'MinhaSenhaForte99');
      expect(reg.username).toBe('GokuBR');

      // Duplicate nick rejected
      expect(() => vault.register('gokubr', 'OutraSenha1')).toThrow('já está cadastrado');

      // Vault file on disk must be encrypted and never contain plaintext password or nick in JSON
      const vaultFile = fs.readFileSync(path.join(tmp, 'tenkaichi.vault.enc'), 'utf8');
      expect(vaultFile).not.toContain('MinhaSenhaForte99');
      expect(vaultFile).not.toContain('GokuBR');

      // Reload from disk and verify login
      const reloaded = new LocalVault(tmp);
      const ok = reloaded.login('gokubr', 'MinhaSenhaForte99');
      expect(ok.id).toBe(reg.id);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('locks after 5 wrong attempts and allows owner local password reset without email', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-vault-lock-'));
    try {
      const vault = new LocalVault(tmp);
      const t0 = 1_764_100_000_000;
      vault.register('VegetaBR', 'SenhaOriginal1', t0);

      for (let i = 0; i < 4; i++) {
        expect(() => vault.login('VegetaBR', 'errada', t0 + i)).toThrow('Senha incorreta.');
      }
      expect(() => vault.login('VegetaBR', 'errada', t0 + 5)).toThrow('bloqueada');
      expect(() => vault.login('VegetaBR', 'SenhaOriginal1', t0 + 1000)).toThrow('bloqueada');

      // Owner resets password directly on PC
      const reset = vault.resetPassword('VegetaBR', 'NovaSenhaForte2', t0 + 2000);
      expect(reset.username).toBe('VegetaBR');
      expect(() => vault.login('VegetaBR', 'SenhaOriginal1', t0 + 3000)).toThrow('Senha incorreta.');
      const logged = vault.login('VegetaBR', 'NovaSenhaForte2', t0 + 4000);
      expect(logged.id).toBe(reset.id);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Cloud Auth Link-Email & hasEmail Contract', () => {
  test('cloudLoginAccount preserves hasEmail=false for legacy accounts and cloudLinkAccountEmail binds Gmail', async () => {
    const origFetch = globalThis.fetch;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      calls.push({ url, body });

      if (url.endsWith('/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            id: 'u-1',
            username: 'LegacyUser',
            uuid: '00000000-0000-3000-8000-000000000001',
            token: 'tok.sig',
            hasEmail: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/v1/auth/link-email')) {
        if (body.email === 'taken@gmail.com') {
          return new Response(JSON.stringify({ error: 'Este e-mail já está em uso.' }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            ok: true,
            id: 'u-1',
            username: 'LegacyUser',
            uuid: '00000000-0000-3000-8000-000000000001',
            token: 'tok2.sig',
            hasEmail: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    }) as typeof fetch;

    try {
      const login = await cloudLoginAccount('https://auth.example.com', 'LegacyUser', 'Senha123');
      expect(login.hasEmail).toBe(false);

      await expect(
        cloudLinkAccountEmail('http://insecure.example.com', 'LegacyUser', 'Senha123', 'user@gmail.com')
      ).rejects.toThrow('HTTPS obrigatório');

      try {
        await cloudLinkAccountEmail('https://auth.example.com', 'LegacyUser', 'Senha123', 'taken@gmail.com');
        throw new Error('Expected 409');
      } catch (err) {
        expect(err).toBeInstanceOf(CloudAuthError);
        expect((err as CloudAuthError).status).toBe(409);
      }

      const linked = await cloudLinkAccountEmail(
        'https://auth.example.com/',
        '  LegacyUser  ',
        'Senha123',
        '  user@gmail.com  '
      );
      expect(linked.hasEmail).toBe(true);
      expect(linked.token).toBe('tok2.sig');
      expect(calls[calls.length - 1].body).toEqual({
        username: 'LegacyUser',
        password: 'Senha123',
        email: 'user@gmail.com',
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
