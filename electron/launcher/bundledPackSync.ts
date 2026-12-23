import fs from 'node:fs';
import path from 'node:path';

export interface SyncResult {
  copied: number;
  skipped: number;
  sourceDir: string | null;
}

export function resolveBundledPackDir(candidates: string[] = []): string | null {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const defaults = [
    ...candidates,
    resourcesPath ? path.join(resourcesPath, 'bundled-pack') : '',
    path.join(__dirname, '..', '..', 'bundled-pack'),
    path.join(process.cwd(), 'bundled-pack'),
  ].filter(Boolean);

  for (const dir of defaults) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return null;
}

function copyIfMissingOrDifferentSize(src: string, dst: string): boolean {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (fs.existsSync(dst)) {
    const s1 = fs.statSync(src);
    const s2 = fs.statSync(dst);
    if (s1.size === s2.size) return false;
  }
  fs.copyFileSync(src, dst);
  return true;
}

function seedDirectoryRecursive(srcDir: string, dstDir: string): { copied: number; skipped: number } {
  let copied = 0;
  let skipped = 0;
  if (!fs.existsSync(srcDir)) return { copied, skipped };

  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      const sub = seedDirectoryRecursive(srcPath, dstPath);
      copied += sub.copied;
      skipped += sub.skipped;
    } else if (!fs.existsSync(dstPath)) {
      fs.copyFileSync(srcPath, dstPath);
      copied++;
    } else {
      skipped++;
    }
  }
  return { copied, skipped };
}

/** keepNewer: jar baixado depois do build do launcher (auto-update) não volta para a versão embutida. */
async function copyIfMissingOrDifferentSizeAsync(src: string, dst: string, keepNewer = false): Promise<boolean> {
  try {
    const s1 = await fs.promises.stat(src);
    await fs.promises.mkdir(path.dirname(dst), { recursive: true });
    try {
      const s2 = await fs.promises.stat(dst);
      if (s1.size === s2.size || (keepNewer && s2.mtimeMs > s1.mtimeMs)) return false;
    } catch {
      // dst missing
    }
    await fs.promises.copyFile(src, dst);
    return true;
  } catch {
    return false;
  }
}

async function seedDirectoryRecursiveAsync(
  srcDir: string,
  dstDir: string
): Promise<{ copied: number; skipped: number }> {
  let copied = 0;
  let skipped = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(srcDir, { withFileTypes: true });
  } catch {
    return { copied, skipped };
  }

  await fs.promises.mkdir(dstDir, { recursive: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      const sub = await seedDirectoryRecursiveAsync(srcPath, dstPath);
      copied += sub.copied;
      skipped += sub.skipped;
    } else if (!fs.existsSync(dstPath)) {
      await fs.promises.copyFile(srcPath, dstPath);
      copied++;
    } else {
      skipped++;
    }
  }
  return { copied, skipped };
}

export async function syncBundledPackAsync(instanceDir: string, bundledDir: string | null): Promise<SyncResult> {
  if (!bundledDir || !fs.existsSync(bundledDir)) {
    return { copied: 0, skipped: 0, sourceDir: null };
  }

  let copied = 0;
  let skipped = 0;

  const srcMods = path.join(bundledDir, 'mods');
  const dstMods = path.join(instanceDir, 'mods');
  if (fs.existsSync(srcMods)) {
    await fs.promises.mkdir(dstMods, { recursive: true });
    const modFiles = (await fs.promises.readdir(srcMods)).filter((f) => f.endsWith('.jar'));
    const allowedMods = new Set(modFiles.map((f) => f.toLowerCase()));

    // Remove obsolete JARs and stale Sinytra .connector folder left over from older launcher versions
    for (const existing of await fs.promises.readdir(dstMods)) {
      const lower = existing.toLowerCase();
      if (lower === '.connector') {
        await fs.promises.rm(path.join(dstMods, existing), { recursive: true, force: true }).catch(() => {});
      } else if (lower.endsWith('.jar') && !allowedMods.has(lower)) {
        await fs.promises.rm(path.join(dstMods, existing), { force: true }).catch(() => {});
      }
    }

    await Promise.all(
      modFiles.map(async (file) => {
        if (fs.existsSync(path.join(dstMods, `${file}.disabled`))) {
          skipped++;
          return;
        }
        if (await copyIfMissingOrDifferentSizeAsync(path.join(srcMods, file), path.join(dstMods, file), true)) {
          copied++;
        } else {
          skipped++;
        }
      })
    );
  }

  for (const folder of ['resourcepacks', 'shaderpacks']) {
    const srcFolder = path.join(bundledDir, folder);
    const dstFolder = path.join(instanceDir, folder);
    if (!fs.existsSync(srcFolder)) continue;
    await fs.promises.mkdir(dstFolder, { recursive: true });
    const files = await fs.promises.readdir(srcFolder);
    await Promise.all(
      files.map(async (file) => {
        if (await copyIfMissingOrDifferentSizeAsync(path.join(srcFolder, file), path.join(dstFolder, file))) {
          copied++;
        } else {
          skipped++;
        }
      })
    );
  }

  for (const folder of ['config', 'defaultconfigs']) {
    const res = await seedDirectoryRecursiveAsync(path.join(bundledDir, folder), path.join(instanceDir, folder));
    copied += res.copied;
    skipped += res.skipped;
  }

  for (const rootFile of ['options.txt', 'servers.dat']) {
    const srcFile = path.join(bundledDir, rootFile);
    const dstFile = path.join(instanceDir, rootFile);
    if (fs.existsSync(srcFile) && !fs.existsSync(dstFile)) {
      await fs.promises.copyFile(srcFile, dstFile);
      copied++;
    }
  }

  return { copied, skipped, sourceDir: bundledDir };
}

export function syncBundledPack(instanceDir: string, bundledDir: string | null): SyncResult {
  if (!bundledDir || !fs.existsSync(bundledDir)) {
    return { copied: 0, skipped: 0, sourceDir: null };
  }

  let copied = 0;
  let skipped = 0;

  // 1. Mods: prune obsolete JARs / stale .connector, then ensure bundled mods are present and updated
  const srcMods = path.join(bundledDir, 'mods');
  const dstMods = path.join(instanceDir, 'mods');
  if (fs.existsSync(srcMods)) {
    fs.mkdirSync(dstMods, { recursive: true });
    const modFiles = fs.readdirSync(srcMods).filter((f) => f.endsWith('.jar'));
    const allowedMods = new Set(modFiles.map((f) => f.toLowerCase()));

    for (const existing of fs.readdirSync(dstMods)) {
      const lower = existing.toLowerCase();
      if (lower === '.connector') {
        fs.rmSync(path.join(dstMods, existing), { recursive: true, force: true });
      } else if (lower.endsWith('.jar') && !allowedMods.has(lower)) {
        fs.rmSync(path.join(dstMods, existing), { force: true });
      }
    }

    for (const file of modFiles) {
      if (fs.existsSync(path.join(dstMods, `${file}.disabled`))) {
        skipped++;
        continue;
      }
      if (copyIfMissingOrDifferentSize(path.join(srcMods, file), path.join(dstMods, file))) {
        copied++;
      } else {
        skipped++;
      }
    }
  }

  // 2. Resourcepacks & Shaderpacks: copy if missing or size differs
  for (const folder of ['resourcepacks', 'shaderpacks']) {
    const srcFolder = path.join(bundledDir, folder);
    const dstFolder = path.join(instanceDir, folder);
    if (!fs.existsSync(srcFolder)) continue;
    fs.mkdirSync(dstFolder, { recursive: true });
    for (const file of fs.readdirSync(srcFolder)) {
      if (copyIfMissingOrDifferentSize(path.join(srcFolder, file), path.join(dstFolder, file))) {
        copied++;
      } else {
        skipped++;
      }
    }
  }

  // 3. Configs & defaultconfigs (recursive): seed only files not yet present in instance
  for (const folder of ['config', 'defaultconfigs']) {
    const res = seedDirectoryRecursive(path.join(bundledDir, folder), path.join(instanceDir, folder));
    copied += res.copied;
    skipped += res.skipped;
  }

  // 4. Root instance files (options.txt, servers.dat)
  for (const rootFile of ['options.txt', 'servers.dat']) {
    const srcFile = path.join(bundledDir, rootFile);
    const dstFile = path.join(instanceDir, rootFile);
    if (fs.existsSync(srcFile) && !fs.existsSync(dstFile)) {
      fs.copyFileSync(srcFile, dstFile);
      copied++;
    }
  }

  return { copied, skipped, sourceDir: bundledDir };
}
