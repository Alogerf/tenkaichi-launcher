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
  const timer = setTimeout(() => controller.abort(), 8000);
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

export async function syncRemoteModpack(
  instanceDir: string,
  manifestUrl: string | undefined,
  onProgress?: (msg: string, percent?: number) => void
): Promise<ModpackSyncResult> {
  if (!manifestUrl || !manifestUrl.trim().startsWith('https://')) {
    return { updated: 0, skipped: 0, pruned: 0, offline: true };
  }

  let manifest: ModpackManifest;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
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

      const dlRes = await fetch(mod.url, { signal: AbortSignal.timeout(600_000) });
      if (!dlRes.ok) {
        throw new Error(`Falha ao baixar mod ${mod.fileName} (HTTP ${dlRes.status}).`);
      }
      const buf = Buffer.from(await dlRes.arrayBuffer());
      const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
      if (actualHash !== mod.sha256) {
        throw new Error(`Falha de integridade ao atualizar ${mod.fileName} (SHA-256 inválido).`);
      }

      const tmpPath = `${dstPath}.tmp`;
      staged.push({ tmpPath, dstPath });
      fs.writeFileSync(tmpPath, buf);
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
