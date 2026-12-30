import { describe, expect, test } from 'bun:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore } from '../electron/auth/accountStore';
import { computeOfflineUuid, validateMinecraftUsername } from '../electron/auth/offline';
import { parseJavaVersionOutput } from '../electron/launcher/javaManager';
import { buildOptimizedJvmFlags } from '../electron/launcher/gameRunner';
import { computeBridgeToken, createEphemeralLauncherSession } from '../electron/launcher/launcherBridge';
import { syncBundledPack, syncBundledPackAsync } from '../electron/launcher/bundledPackSync';
import { downloadWithResume, syncRemoteModpack, validateManifestEntry } from '../electron/launcher/modpackUpdater';
import { dedupeLibraries, isRuleAllowed, loadOrFetchMinecraftMeta, mavenCoordsToRelativePath } from '../electron/launcher/minecraftDownloader';
import {
  buildHandshakePacket,
  extractStatusJsonFromFrames,
  parseMinecraftStatusPayload,
} from '../electron/network/serverPing';

describe('Offline Auth & UUIDv3', () => {
  test('validates Minecraft usernames', () => {
    expect(validateMinecraftUsername('alogerf')).toBeNull();
    expect(validateMinecraftUsername('Goku_BR1')).toBeNull();
    expect(validateMinecraftUsername('ab')).not.toBeNull();
    expect(validateMinecraftUsername('nick com espaco')).not.toBeNull();
    expect(validateMinecraftUsername('12345678901234567')).not.toBeNull();
  });

  test('computes deterministic OfflinePlayer UUIDv3 matching Minecraft', () => {
    // Known reference: OfflinePlayer:alogerf -> RFC4122 v3 UUID
    const uuid = computeOfflineUuid('alogerf');
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(computeOfflineUuid('alogerf')).toBe(uuid);
    expect(computeOfflineUuid('Notch')).toBe('b50ad385-829d-3141-a216-7e7d7539ba7f');
  });
});

describe('Tenkaichi Launcher <-> Mod Auto-Login Bridge', () => {
  test('computes HMAC-SHA256 token matching Java LauncherBridgeConfig', () => {
    const token = computeBridgeToken(
      'alogerf',
      'msa',
      1764100000,
      'tenkaichi-launcher-bridge-2026-v1'
    );
    expect(token).toHaveLength(64);
    expect(token).toBe(
      computeBridgeToken(
        'Alogerf',
        'msa',
        1764100000,
        'tenkaichi-launcher-bridge-2026-v1'
      )
    );
  });

  test('writes ephemeral session file with 0600 and cleans up', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-bridge-test-'));
    try {
      const prepared = createEphemeralLauncherSession({
        mode: 'offline',
        username: 'Kaique',
        uuid: computeOfflineUuid('Kaique'),
        password: 'secret',
        secret: 'tenkaichi-launcher-bridge-2026-v1',
        sessionDir: tmpDir,
      });
      expect(fs.existsSync(prepared.sessionFilePath)).toBeTrue();
      expect(prepared.jvmArgs).toContain('-Dtenkaichi.launcher=true');
      const parsed = JSON.parse(fs.readFileSync(prepared.sessionFilePath, 'utf8'));
      expect(parsed.mode).toBe('offline');
      expect(parsed.username).toBe('Kaique');
      expect(parsed.password).toBe('secret');
      expect(parsed.token).toHaveLength(64);
      prepared.cleanup();
      expect(fs.existsSync(prepared.sessionFilePath)).toBeFalse();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('AccountStore', () => {
  test('persists offline accounts, encrypts password, switches active & removes', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-acc-test-'));
    try {
      const store = new AccountStore(tmpDir);
      const acc1 = store.addOfflineAccount('GokuBR', 'minhaSenha123');
      expect(acc1.mode).toBe('offline');
      expect(acc1.active).toBeTrue();
      expect(acc1.hasServerPassword).toBeTrue();
      expect(store.getDecryptedServerPassword(acc1.id)).toBe('minhaSenha123');

      const acc2 = store.addOfflineAccount('VegetaBR');
      expect(acc2.active).toBeTrue();

      const switched = store.setActiveAccount(acc1.id);
      expect(switched.find((a) => a.id === acc1.id)?.active).toBeTrue();

      const reloaded = new AccountStore(tmpDir);
      expect(reloaded.listAccounts()).toHaveLength(2);
      expect(reloaded.getDecryptedServerPassword(acc1.id)).toBe('minhaSenha123');

      const afterRemove = reloaded.removeAccount(acc1.id);
      expect(afterRemove).toHaveLength(1);
      expect(afterRemove[0].id).toBe(acc2.id);
      expect(afterRemove[0].active).toBeTrue();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Minecraft Server Ping & Downloader Helpers', () => {
  test('builds handshake packet and parses status frame', () => {
    const handshake = buildHandshakePacket('jogar.tenkaichidmz.com.br', 25565, 763);
    expect(handshake.length).toBeGreaterThan(10);

    const payloadJson = JSON.stringify({
      version: { name: '1.20.1', protocol: 763 },
      players: { max: 1000, online: 142 },
      description: { text: 'Tenkaichi Server' },
    });
    const strBuf = Buffer.from(payloadJson, 'utf8');
    // Build VarInt-framed 0x00 response packet manually
    const writeVarInt = (n: number) => {
      const out: number[] = [];
      let v = n;
      do {
        let b = v & 0x7f;
        v >>>= 7;
        if (v) b |= 0x80;
        out.push(b);
      } while (v);
      return Buffer.from(out);
    };
    const inner = Buffer.concat([Buffer.from([0x00]), writeVarInt(strBuf.length), strBuf]);
    const frame = Buffer.concat([writeVarInt(inner.length), inner]);

    const extracted = extractStatusJsonFromFrames(frame);
    expect(extracted).toBe(payloadJson);
    const parsed = parseMinecraftStatusPayload(extracted!, 'jogar.tenkaichidmz.com.br', 25565, 19);
    expect(parsed.online).toBeTrue();
    expect(parsed.playersOnline).toBe(142);
    expect(parsed.playersMax).toBe(1000);
    expect(parsed.version).toBe('1.20.1');
  });

  test('evaluates OS and feature rules, deduplicates libraries, and formats Maven coordinates', () => {
    expect(isRuleAllowed([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }], 'linux')).toBeTrue();
    expect(isRuleAllowed([{ action: 'allow', os: { name: 'windows' } }], 'linux')).toBeFalse();
    expect(isRuleAllowed([{ action: 'allow', features: { is_demo_user: true } }], 'linux')).toBeFalse();
    expect(isRuleAllowed([{ action: 'allow', features: { has_custom_resolution: true } }], 'linux')).toBeFalse();
    expect(mavenCoordsToRelativePath('net.minecraftforge:fmlloader:1.20.1-47.4.10')).toBe(
      'net/minecraftforge/fmlloader/1.20.1-47.4.10/fmlloader-1.20.1-47.4.10.jar'
    );
    const deduped = dedupeLibraries([
      [{ name: 'org.ow2.asm:asm:9.3' }],
      [{ name: 'org.ow2.asm:asm:9.8' }, { name: 'org.lwjgl:lwjgl:3.3.1', rules: [{ action: 'allow', os: { name: 'linux' } }] }],
    ], 'linux');
    expect(deduped.map((d) => d.name)).toEqual(['org.ow2.asm:asm:9.8', 'org.lwjgl:lwjgl:3.3.1']);

    // Ensure installertools does not match :installer check
    expect('net.minecraftforge:installertools:1.4.1'.endsWith(':installer')).toBeFalse();
    expect('net.minecraftforge:forge:1.20.1-47.4.10:installer'.endsWith(':installer')).toBeTrue();
  });

  test('syncs bundled pack mods/configs without overwriting existing user config', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-pack-test-'));
    try {
      const bundled = path.join(tmp, 'bundled');
      const inst = path.join(tmp, 'instance');
      fs.mkdirSync(path.join(bundled, 'mods'), { recursive: true });
      fs.mkdirSync(path.join(bundled, 'config'), { recursive: true });
      fs.mkdirSync(path.join(inst, 'mods', '.connector'), { recursive: true });
      fs.mkdirSync(path.join(inst, 'config'), { recursive: true });

      fs.writeFileSync(path.join(bundled, 'mods', 'dragonminez-2.2.1.jar'), 'mod-bytes');
      fs.writeFileSync(path.join(inst, 'mods', 'fabric-lifecycle-events-v1.jar'), 'stale-fabric');
      fs.writeFileSync(path.join(inst, 'mods', '.connector', 'cache.bin'), 'stale');
      fs.writeFileSync(path.join(bundled, 'config', 'tenkaichi_menu.json'), '{"new":true}');
      fs.writeFileSync(path.join(inst, 'config', 'tenkaichi_menu.json'), '{"custom":true}');

      const res = syncBundledPack(inst, bundled);
      expect(res.copied).toBe(1);
      expect(fs.readFileSync(path.join(inst, 'mods', 'dragonminez-2.2.1.jar'), 'utf8')).toBe('mod-bytes');
      expect(fs.existsSync(path.join(inst, 'mods', 'fabric-lifecycle-events-v1.jar'))).toBeFalse();
      expect(fs.existsSync(path.join(inst, 'mods', '.connector'))).toBeFalse();
      expect(fs.readFileSync(path.join(inst, 'config', 'tenkaichi_menu.json'), 'utf8')).toBe('{"custom":true}');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('parses Java 17 version output', () => {
    const out = parseJavaVersionOutput('openjdk version "17.0.15" 2025-04-15\nOpenJDK Runtime Environment Microsoft-11369942');
    expect(out.major).toBe(17);
    expect(out.version).toBe('17.0.15');
  });

  test('reuses cached Mojang version JSON offline without fetching network', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-meta-test-'));
    const origFetch = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;
    try {
      const vDir = path.join(tmp, '1.20.1');
      fs.mkdirSync(vDir, { recursive: true });
      const sampleMeta = {
        id: '1.20.1',
        mainClass: 'net.minecraft.client.main.Main',
        assetIndex: { id: '5', url: 'https://example.invalid/5.json', sha1: 'abc' },
        downloads: { client: { url: 'https://example.invalid/client.jar', sha1: 'def' } },
        libraries: [],
      };
      fs.writeFileSync(path.join(vDir, '1.20.1.json'), JSON.stringify(sampleMeta), 'utf8');

      const loaded = await loadOrFetchMinecraftMeta(tmp, '1.20.1');
      expect(loaded.id).toBe('1.20.1');
      expect(loaded.assetIndex.id).toBe('5');
    } finally {
      globalThis.fetch = origFetch;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('syncs bundled pack asynchronously and skips identical files', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-pack-async-test-'));
    try {
      const bundled = path.join(tmp, 'bundled');
      const inst = path.join(tmp, 'instance');
      fs.mkdirSync(path.join(bundled, 'mods'), { recursive: true });
      fs.mkdirSync(path.join(bundled, 'config'), { recursive: true });
      fs.mkdirSync(path.join(inst, 'mods', '.connector'), { recursive: true });
      fs.writeFileSync(path.join(bundled, 'mods', 'tenkaichigeral-1.0.0.jar'), 'jar-v1');
      fs.writeFileSync(path.join(inst, 'mods', 'old-mod.jar'), 'stale');
      fs.writeFileSync(path.join(bundled, 'config', 'custom.json'), '{"ok":1}');

      const first = await syncBundledPackAsync(inst, bundled);
      expect(first.copied).toBe(2);
      expect(fs.existsSync(path.join(inst, 'mods', 'old-mod.jar'))).toBeFalse();
      expect(fs.existsSync(path.join(inst, 'mods', '.connector'))).toBeFalse();
      const second = await syncBundledPackAsync(inst, bundled);
      expect(second.copied).toBe(0);
      expect(second.skipped).toBe(2);

      // jar baixado pelo auto-update (mais novo) fica; launcher mais novo que o jar atualiza
      const jar = path.join(inst, 'mods', 'tenkaichigeral-1.0.0.jar');
      fs.writeFileSync(jar, 'jar-v2-baixado');
      fs.utimesSync(jar, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
      await syncBundledPackAsync(inst, bundled);
      expect(fs.readFileSync(jar, 'utf8')).toBe('jar-v2-baixado');
      fs.utimesSync(jar, new Date(0), new Date(0));
      await syncBundledPackAsync(inst, bundled);
      expect(fs.readFileSync(jar, 'utf8')).toBe('jar-v1');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('injects optimized G1GC flags and respects explicit custom GC/quoted JVM args', () => {
    const withDefaults = buildOptimizedJvmFlags(['-DFoo=bar'], '"-Dmy.prop=hello world" -XX:+PerfDisableSharedMem');
    expect(withDefaults).toContain('-XX:+UseG1GC');
    expect(withDefaults).toContain('-XX:MaxGCPauseMillis=100');
    expect(withDefaults).toContain('-Dmy.prop=hello world');
    expect(withDefaults).toContain('-XX:+PerfDisableSharedMem');

    const withZgc = buildOptimizedJvmFlags([], '-XX:+UseZGC -XX:+ZGenerational');
    expect(withZgc).toEqual(['-XX:+UseZGC', '-XX:+ZGenerational']);
  });

  test('validates remote modpack entries and blocks path traversal / non-HTTPS URLs', () => {
    const validHash = 'a'.repeat(64);
    expect(
      validateManifestEntry({
        fileName: 'tenkaichigeral-1.0.0.jar',
        size: 1024,
        sha256: validHash,
        url: 'https://github.com/alogerf/tenkaichi-launcher/releases/latest/download/tenkaichigeral-1.0.0.jar',
      })
    ).not.toBeNull();
    expect(
      validateManifestEntry({
        fileName: '../evil.jar',
        size: 1024,
        sha256: validHash,
        url: 'https://example.com/evil.jar',
      })
    ).toBeNull();
    expect(
      validateManifestEntry({
        fileName: 'ok.jar',
        size: 1024,
        sha256: validHash,
        url: 'http://insecure.example.com/ok.jar',
      })
    ).toBeNull();
  });

  test('syncRemoteModpack retoma download interrompido e não roda duas vezes ao mesmo tempo', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-resume-'));
    const origFetch = globalThis.fetch;
    try {
      const bytes = Buffer.from('0123456789');
      const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
      let manifests = 0;
      const ranges: Array<string | null> = [];
      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        if (String(url).endsWith('manifest.json')) {
          manifests++;
          return new Response(
            JSON.stringify({ mods: [{ fileName: 'm.jar', size: 10, sha256, url: 'https://example.invalid/m.jar' }] })
          );
        }
        const range = new Headers(init?.headers).get('range');
        ranges.push(range);
        if (range) return new Response(bytes.subarray(4), { status: 206 });
        let sent = false;
        return new Response(
          new ReadableStream({
            pull(c) {
              if (sent) return c.error(new Error('rede caiu'));
              sent = true;
              c.enqueue(new Uint8Array(bytes.subarray(0, 4)));
            },
          })
        );
      }) as unknown as typeof fetch;

      const url = 'https://example.invalid/manifest.json';
      const [a, b] = await Promise.all([syncRemoteModpack(tmp, url), syncRemoteModpack(tmp, url)]);
      expect(a).toEqual(b);
      expect(manifests).toBe(1);
      expect(ranges).toEqual([null, 'bytes=4-']);
      expect(fs.readFileSync(path.join(tmp, 'mods', 'm.jar'), 'utf8')).toBe('0123456789');
    } finally {
      globalThis.fetch = origFetch;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('download mudo é cortado e retomado', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-stall-'));
    const origFetch = globalThis.fetch;
    try {
      const ranges: Array<string | null> = [];
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const range = new Headers(init?.headers).get('range');
        ranges.push(range);
        if (range) return new Response('456789', { status: 206 });
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode('0123'));
              init?.signal?.addEventListener('abort', () => c.error(new Error('abortado')));
            },
          })
        );
      }) as unknown as typeof fetch;
      const dst = path.join(tmp, 'm.jar.tmp');
      await downloadWithResume({ fileName: 'm.jar', size: 10, sha256: '', url: 'https://example.invalid/m.jar' }, dst, 3, 1, 50);
      expect(ranges).toEqual([null, 'bytes=4-']);
      expect(fs.readFileSync(dst, 'utf8')).toBe('0123456789');
    } finally {
      globalThis.fetch = origFetch;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('syncRemoteModpack downloads verified mods, prunes stale jars, and rejects tampered hash', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenkaichi-remote-mods-'));
    const origFetch = globalThis.fetch;
    try {
      const modsDir = path.join(tmp, 'mods');
      fs.mkdirSync(modsDir, { recursive: true });
      fs.writeFileSync(path.join(modsDir, 'stale.jar'), 'old');

      const goodBytes = Buffer.from('verified-mod-bytes');
      const goodHash = crypto.createHash('sha256').update(goodBytes).digest('hex');

      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.endsWith('modpack-manifest.json')) {
          return new Response(
            JSON.stringify({
              version: '1.0.0',
              generatedAt: new Date().toISOString(),
              mods: [
                {
                  fileName: 'good-mod.jar',
                  size: goodBytes.byteLength,
                  sha256: goodHash,
                  url: 'https://example.invalid/good-mod.jar',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(goodBytes, { status: 200 });
      }) as unknown as typeof fetch;

      const res = await syncRemoteModpack(tmp, 'https://example.invalid/modpack-manifest.json');
      expect(res.offline).toBeFalse();
      expect(res.updated).toBe(1);
      expect(res.pruned).toBe(1);
      expect(fs.existsSync(path.join(modsDir, 'stale.jar'))).toBeFalse();
      expect(fs.readFileSync(path.join(modsDir, 'good-mod.jar'), 'utf8')).toBe('verified-mod-bytes');

      // Tampered download must fail hash verification
      fs.unlinkSync(path.join(modsDir, 'good-mod.jar'));
      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.endsWith('modpack-manifest.json')) {
          return new Response(
            JSON.stringify({
              version: '1.0.0',
              generatedAt: new Date().toISOString(),
              mods: [
                {
                  fileName: 'good-mod.jar',
                  size: goodBytes.byteLength,
                  sha256: goodHash,
                  url: 'https://example.invalid/good-mod.jar',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(Buffer.from('tampered!'), { status: 200 });
      }) as unknown as typeof fetch;

      await expect(
        syncRemoteModpack(tmp, 'https://example.invalid/modpack-manifest.json')
      ).rejects.toThrow('SHA-256');
      expect(fs.existsSync(path.join(modsDir, 'good-mod.jar.tmp'))).toBeFalse();

      // 404 manifest gracefully falls back as offline
      globalThis.fetch = (async () => new Response('not found', { status: 404 })) as unknown as typeof fetch;
      const offlineRes = await syncRemoteModpack(tmp, 'https://example.invalid/modpack-manifest.json');
      expect(offlineRes.offline).toBeTrue();
    } finally {
      globalThis.fetch = origFetch;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
