import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore } from '../electron/auth/accountStore';
import {
  needsMinecraftRefresh,
  pollDeviceCodeToMinecraft,
  resolveMinecraftSession,
  type MicrosoftAuthBundle,
} from '../electron/auth/microsoft';
import { authFetch, setSystemFetch } from '../electron/network/httpClient';

const realFetch = globalThis.fetch;
const fail = async () => {
  throw new TypeError('fetch failed');
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  globalThis.fetch = realFetch;
  setSystemFetch(undefined);
});

describe('Login Microsoft com rede ruim', () => {
  test('fetch do Node falha e o do sistema assume', async () => {
    globalThis.fetch = fail as unknown as typeof fetch;
    setSystemFetch(async () => json({ ok: true }));
    const res = await authFetch('https://login.microsoftonline.com/x', {}, { delayMs: 1 });
    expect(res.status).toBe(200);
  });

  test('sem rede nenhuma, diz o host e o que verificar', async () => {
    globalThis.fetch = fail as unknown as typeof fetch;
    let msg = '';
    try {
      await authFetch('https://login.microsoftonline.com/x', {}, { delayMs: 1 });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg.startsWith('Falha de conexão com login.microsoftonline.com')).toBe(true);
  });

  test('quedas em cada etapa não derrubam o login inteiro', async () => {
    const seen = new Map<string, number>();
    globalThis.fetch = (async (url: string) => {
      const n = (seen.get(url) || 0) + 1;
      seen.set(url, n);
      if (n === 1) return fail();
      if (url.includes('/token')) return json({ access_token: 'a', refresh_token: 'r', expires_in: 3600 });
      if (url.includes('user.auth')) return json({ Token: 'x', DisplayClaims: { xui: [{ uhs: 'u' }] } });
      if (url.includes('xsts')) return json({ Token: 'y' });
      if (url.includes('login_with_xbox')) return json({ access_token: 'mc', expires_in: 86400 });
      if (url.includes('entitlements')) return json({ items: [{ name: 'game_minecraft' }] });
      return json({ id: '0'.repeat(32), name: 'Teste' });
    }) as unknown as typeof fetch;
    const b = await pollDeviceCodeToMinecraft('id', 'code', 1);
    expect(b.username).toBe('Teste');
    expect(b.mcAccessToken).toBe('mc');
  }, 20_000);

  test('sessão é renovada antes de poder vencer com o jogo aberto', () => {
    const h = 3_600_000;
    expect(needsMinecraftRefresh(undefined, 0)).toBe(true);
    expect(needsMinecraftRefresh(2 * h, 0)).toBe(true);
    expect(needsMinecraftRefresh(20 * h, 0)).toBe(false);
  });
});

const HOUR = 3_600_000;
const bundle = (over: Partial<MicrosoftAuthBundle> = {}): MicrosoftAuthBundle => ({
  msaAccessToken: 'msa-token',
  msaRefreshToken: 'refresh-token',
  msaExpiresAt: 1,
  mcAccessToken: 'mc-token',
  mcExpiresAt: 2,
  uuid: 'u1',
  username: 'Original',
  ownsMinecraft: true,
  ...over,
});
const message = async (p: Promise<unknown>) => p.then(() => '', (e) => (e as Error).message);
const mockFetch = (fn: (url: string, init?: RequestInit) => Promise<Response>) => {
  globalThis.fetch = fn as unknown as typeof fetch;
};

describe('Sessão usada para abrir o jogo', () => {
  const acc = (hours: number) => ({ mcAccessToken: 'mc', mcExpiresAt: Date.now() + hours * HOUR, msaRefreshToken: 'r' });
  const log = () => {};

  test('sessão boa e longe de vencer não renova', async () => {
    mockFetch(async (url) => (url.includes('/profile') ? json({}) : fail()));
    expect((await resolveMinecraftSession(acc(20), 'id', log)).accessToken).toBe('mc');
  });

  test('perto de vencer, renovação com erro segue com a guardada', async () => {
    mockFetch(async (url) => (url.includes('/token') ? json({ error: 'invalid_grant' }, 400) : json({})));
    expect((await resolveMinecraftSession(acc(5), 'id', log)).accessToken).toBe('mc');
  });

  test('sem rede até a Mojang, nem tenta renovar', async () => {
    let token = 0;
    mockFetch(async (url) => {
      if (url.includes('/token')) token++;
      return fail();
    });
    expect((await resolveMinecraftSession(acc(5), 'id', log)).accessToken).toBe('mc');
    expect(token).toBe(0);
  });

  test('vencida: só refresh recusado manda entrar de novo', async () => {
    mockFetch(async () => json({ error: 'invalid_grant' }, 400));
    expect(await message(resolveMinecraftSession(acc(-1), 'id', log))).toContain('venceu');
    mockFetch(async (url) =>
      url.includes('/token') ? json({ access_token: 'a' }) : json({ Message: 'fora do ar' }, 429)
    );
    expect(await message(resolveMinecraftSession(acc(-1), 'id', log))).toContain('[XBL 429] fora do ar');
  });
});

describe('Login Microsoft: limite, cancelamento e código usado', () => {
  test('429 sem espera curta não é repetido; com Retry-After curto espera', async () => {
    let calls = 0;
    mockFetch(async () => (calls++, json({}, 429)));
    expect((await authFetch('https://x.test/', {}, { delayMs: 1 })).status).toBe(429);
    expect(calls).toBe(1);
    calls = 0;
    mockFetch(async () =>
      calls++ === 0 ? new Response('', { status: 429, headers: { 'retry-after': '1' } }) : json({})
    );
    expect((await authFetch('https://x.test/', {}, { delayMs: 1 })).status).toBe(200);
  });

  test('cancelar durante a etapa Xbox encerra o login', async () => {
    const ctl = new AbortController();
    mockFetch(async (url, init) => {
      if (url.includes('/token')) return json({ access_token: 'a' });
      ctl.abort();
      init?.signal?.throwIfAborted();
      return json({ Token: 'x', DisplayClaims: { xui: [{ uhs: 'u' }] } });
    });
    expect(await message(pollDeviceCodeToMinecraft('id', 'code', 1, ctl.signal))).toBe('Login Microsoft cancelado.');
  });

  test('código já usado pede um novo', async () => {
    mockFetch(async () => json({ error: 'invalid_grant', error_description: 'AADSTS' }, 400));
    expect(await message(pollDeviceCodeToMinecraft('id', 'code', 1))).toContain('Gere um novo código');
  });
});

describe('Conta Microsoft guardada', () => {
  const withDir = (fn: (dir: string, raw: () => string) => void) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-acc-'));
    try {
      fn(dir, () => fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  test('tokens ficam criptografados e abrem iguais depois de reiniciar', () => {
    withDir((dir, raw) => {
      new AccountStore(dir).upsertMicrosoftAccount(bundle());
      for (const t of ['msa-token', 'refresh-token', 'mc-token']) expect(raw()).not.toContain(t);
      const rec = new AccountStore(dir).getActiveRecord();
      expect(rec?.msaRefreshToken).toBe('refresh-token');
      expect(rec?.mcAccessToken).toBe('mc-token');
    });
  });

  test('arquivo antigo em texto puro é convertido sem perder o login', () => {
    withDir((dir, raw) => {
      const old = { ...bundle(), id: 'msa:u1', mode: 'msa', active: true, createdAt: 1, lastUsedAt: 1 };
      fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ formatVersion: 1, accounts: [old] }));
      expect(new AccountStore(dir).getActiveRecord()?.msaRefreshToken).toBe('refresh-token');
      expect(raw()).not.toContain('refresh-token');
    });
  });

  test('renovar tokens não reativa a conta nem recria a removida', () => {
    withDir((dir) => {
      const store = new AccountStore(dir);
      store.upsertMicrosoftAccount(bundle());
      store.addOfflineAccount('Pirata', 'senha123');
      store.updateMicrosoftTokens(bundle({ mcAccessToken: 'novo' }));
      expect(store.getActiveRecord()?.username).toBe('Pirata');
      store.setActiveAccount('msa:u1');
      expect(store.getActiveRecord()?.mcAccessToken).toBe('novo');
      store.removeAccount('msa:u1');
      store.updateMicrosoftTokens(bundle());
      expect(store.listAccounts().length).toBe(1);
    });
  });
});
