import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ModpackManifestEntry {
  fileName: string;
  size: number;
  sha256: string;
  url: string;
}

export interface ModpackManifest {
  version: string;
  generatedAt: string;
  mods: ModpackManifestEntry[];
}

export interface ModpackSyncResult {
  updated: number;
  skipped: number;
  pruned: number;
  offline: boolean;
}

const SAFE_JAR_NAME = /^[A-Za-z0-9._-]+\.jar$/;
const SHA256_HEX = /^[0-9a-f]{64}$/i;

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

export function validateManifestEntry(entry: unknown): ModpackManifestEntry | null {
  if (!entry || typeof entry !== 'object') return null;
  const e = entry as Record<string, unknown>;
  if (typeof e.fileName !== 'string' || !SAFE_JAR_NAME.test(e.fileName)) return null;
  if (typeof e.sha256 !== 'string' || !SHA256_HEX.test(e.sha256)) return null;
  if (typeof e.url !== 'string' || !e.url.startsWith('https://')) return null;
  if (typeof e.size !== 'number' || !Number.isFinite(e.size) || e.size <= 0) return null;
  return {
    fileName: e.fileName,
    size: e.size,
    sha256: e.sha256.toLowerCase(),
    url: e.url,
  };
}

export async function hasPendingModpackUpdate(
  instanceDir: string,
  manifestUrl: string | undefined
): Promise<{ needsUpdate: boolean; version?: string }> {
  if (!manifestUrl || !manifestUrl.trim().startsWith('https://')) {
    return { needsUpdate: false };
  }
  let manifest: ModpackManifest;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(manifestUrl.trim(), { signal: controller.signal });
    if (!res.ok) return { needsUpdate: false };
    const raw = (await res.json()) as Partial<ModpackManifest>;
    if (!Array.isArray(raw.mods)) return { needsUpdate: false };
    const validMods: ModpackManifestEntry[] = [];
    for (const item of raw.mods) {
      const checked = validateManifestEntry(item);
      if (checked) validMods.push(checked);
    }
    if (validMods.length === 0) return { needsUpdate: false };
    manifest = {
      version: typeof raw.version === 'string' ? raw.version : '1.0.0',
      generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
      mods: validMods,
    };
  } catch {
    return { needsUpdate: false };
  } finally {
    clearTimeout(timer);
  }

  const modsDir = path.join(instanceDir, 'mods');
  if (!fs.existsSync(modsDir)) {
    return { needsUpdate: true, version: manifest.version };
  }
  const expectedNames = new Set(manifest.mods.map((m) => m.fileName));
  for (const mod of manifest.mods) {
    const targetPath = path.join(modsDir, mod.fileName);
    if (!fs.existsSync(targetPath)) {
      return { needsUpdate: true, version: manifest.version };
    }
    try {
      const stat = fs.statSync(targetPath);
      if (stat.size !== mod.size || computeFileSha256(targetPath).toLowerCase() !== mod.sha256) {
        return { needsUpdate: true, version: manifest.version };
      }
    } catch {
      return { needsUpdate: true, version: manifest.version };
    }
  }
  for (const existing of fs.readdirSync(modsDir)) {
    if (existing.endsWith('.jar') && !expectedNames.has(existing)) {
      return { needsUpdate: true, version: manifest.version };
    }
  }
  return { needsUpdate: false, version: manifest.version };
}

/** Sem receber nada por este tempo, a conexão morreu: corta e retoma. */
const STALL_MS = 30_000;

/** Baixa para tmpPath retomando de onde parou se a rede cair; conferir o SHA-256 fica com quem chama. */
export async function downloadWithResume(mod: ModpackManifestEntry, tmpPath: string, attempts = 6, waitMs = 2000, stallMs = STALL_MS): Promise<void> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, waitMs));
    const controller = new AbortController();
    let timer = setTimeout(() => controller.abort(), stallMs);
    try {
      const have = fs.existsSync(tmpPath) ? fs.statSync(tmpPath).size : 0;
      if (have >= mod.size) return;
      const res = await fetch(mod.url, {
        signal: controller.signal,
        headers: have > 0 ? { Range: `bytes=${have}-` } : {},
      });
      if (!res.ok || !res.body) throw new Error(`Falha ao baixar mod ${mod.fileName} (HTTP ${res.status}).`);
      const file = await fs.promises.open(tmpPath, res.status === 206 ? 'a' : 'w');
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          clearTimeout(timer);
          timer = setTimeout(() => controller.abort(), stallMs);
          await file.writeFile(chunk);
        }
      } finally {
        await file.close();
      }
      return;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error(`Falha ao baixar mod ${mod.fileName}.`);
}

let running: Promise<ModpackSyncResult> | null = null;
let runningDir = '';
type Progress = (msg: string, percent?: number) => void;
const listeners = new Set<Progress>();

/** Uma sincronização por vez: abrir o jogo durante a de segundo plano espera ela, em vez de disputar os arquivos. */
export async function syncRemoteModpack(
  instanceDir: string,
  manifestUrl: string | undefined,
  onProgress?: (msg: string, percent?: number) => void
): Promise<ModpackSyncResult> {
  if (running && runningDir === instanceDir) {
    if (onProgress) {
      listeners.add(onProgress);
      onProgress('Atualizando mods...', undefined);
    }
    return running;
  }
  runningDir = instanceDir;
  listeners.clear();
  if (onProgress) listeners.add(onProgress);
  const current = runSync(instanceDir, manifestUrl, (msg, percent) => listeners.forEach((l) => l(msg, percent)));
  running = current;
  try {
    return await current;
  } finally {
    if (running === current) {
      running = null;
      listeners.clear();
    }
  }
}

async function runSync(
  instanceDir: string,
  manifestUrl: string | undefined,
  onProgress?: (msg: string, percent?: number) => void
): Promise<ModpackSyncResult> {
  if (!manifestUrl || !manifestUrl.trim().startsWith('https://')) {
    return { updated: 0, skipped: 0, pruned: 0, offline: true };
  }

  let manifest: ModpackManifest;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(manifestUrl.trim(), { signal: controller.signal });
    if (!res.ok) {
      return { updated: 0, skipped: 0, pruned: 0, offline: true };
    }
    const raw = (await res.json()) as Partial<ModpackManifest>;
    if (!Array.isArray(raw.mods)) {
      return { updated: 0, skipped: 0, pruned: 0, offline: true };
    }
    const validMods: ModpackManifestEntry[] = [];
    for (const item of raw.mods) {
      const checked = validateManifestEntry(item);
      if (checked) validMods.push(checked);
    }
    if (validMods.length === 0) {
      return { updated: 0, skipped: 0, pruned: 0, offline: true };
    }
    manifest = {
      version: typeof raw.version === 'string' ? raw.version : '1.0.0',
      generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
      mods: validMods,
    };
  } catch {
    return { updated: 0, skipped: 0, pruned: 0, offline: true };
  } finally {
    clearTimeout(timer);
  }

  const modsDir = path.join(instanceDir, 'mods');
  fs.mkdirSync(modsDir, { recursive: true });

  const allowed = new Set(manifest.mods.map((m) => m.fileName.toLowerCase()));
  let updated = 0;
  let skipped = 0;
  let pruned = 0;

  // Baixa tudo para .tmp antes de mexer na pasta: falha no meio mantém os mods atuais.
  const staged: Array<{ tmpPath: string; dstPath: string }> = [];
  try {
    for (let i = 0; i < manifest.mods.length; i++) {
      const mod = manifest.mods[i];
      const dstPath = path.join(modsDir, mod.fileName);

      if (fs.existsSync(dstPath)) {
        try {
          if (computeFileSha256(dstPath) === mod.sha256) {
            skipped++;
            continue;
          }
        } catch {
          // re-download
        }
      }

      onProgress?.(
        `Atualizando mod ${mod.fileName} (${i + 1}/${manifest.mods.length})...`,
        Math.round(((i + 1) / manifest.mods.length) * 100)
      );

      const tmpPath = `${dstPath}.tmp`;
      fs.rmSync(tmpPath, { force: true });
      staged.push({ tmpPath, dstPath });
      await downloadWithResume(mod, tmpPath);
      if (computeFileSha256(tmpPath) !== mod.sha256) {
        throw new Error(`Falha de integridade ao atualizar ${mod.fileName} (SHA-256 inválido).`);
      }
    }
  } catch (err) {
    for (const { tmpPath } of staged) fs.rmSync(tmpPath, { force: true });
    throw err;
  }

  for (const { tmpPath, dstPath } of staged) {
    fs.renameSync(tmpPath, dstPath);
    updated++;
  }

  for (const existing of fs.readdirSync(modsDir)) {
    const lower = existing.toLowerCase();
    if (lower === '.connector') {
      fs.rmSync(path.join(modsDir, existing), { recursive: true, force: true });
      pruned++;
    } else if (lower.endsWith('.jar') && !allowed.has(lower)) {
      fs.rmSync(path.join(modsDir, existing), { force: true });
      pruned++;
    }
  }

  return { updated, skipped, pruned, offline: false };
}
