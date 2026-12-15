import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { fetchWithRetry } from '../network/httpClient';

function runForgeInstaller(
  javaBinaryPath: string,
  installerPath: string,
  dataDir: string,
  onProgressLine?: (line: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tailLines: string[] = [];
    const child = spawn(javaBinaryPath, ['-jar', installerPath, '--installClient', dataDir], {
      cwd: dataDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const handleChunk = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        tailLines.push(line);
        if (tailLines.length > 40) tailLines.shift();
        onProgressLine?.(line);
      }
    };

    child.stdout?.on('data', handleChunk);
    child.stderr?.on('data', handleChunk);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        const tail = tailLines.slice(-6).join(' | ');
        reject(new Error(`Instalador Forge falhou (código ${code ?? -1})${tail ? `: ${tail}` : ''}`));
      }
    });
  });
}

export interface DownloadTask {
  url: string;
  destPath: string;
  sha1?: string;
  size?: number;
  label?: string;
  optional?: boolean;
}

export interface MinecraftVersionMeta {
  id: string;
  mainClass: string;
  assetIndex: { id: string; url: string; sha1: string };
  downloads: { client: { url: string; sha1: string; size?: number } };
  libraries: MinecraftLibraryEntry[];
  arguments?: {
    jvm?: Array<string | { rules?: MinecraftLibraryRule[]; value: string | string[] }>;
    game?: Array<string | { rules?: MinecraftLibraryRule[]; value: string | string[] }>;
  };
}

export interface MinecraftLibraryRule {
  action: 'allow' | 'disallow';
  os?: { name?: string; arch?: string };
  features?: Record<string, boolean>;
}

export interface MinecraftLibraryEntry {
  name: string;
  rules?: MinecraftLibraryRule[];
  natives?: Record<string, string>;
  downloads?: {
    artifact?: { path?: string; url: string; sha1?: string; size?: number };
    classifiers?: Record<string, { path?: string; url: string; sha1?: string; size?: number }>;
  };
  url?: string;
}

export interface PreparedMinecraftLaunchData {
  mainClass: string;
  classpath: string[];
  nativesDir: string;
  assetsDir: string;
  assetIndexId: string;
  minecraftJarPath: string;
  librariesDir: string;
  versionName: string;
  jvmArgsTemplate: string[];
  gameArgsTemplate: string[];
}

export function currentMojangOsName(): 'linux' | 'windows' | 'osx' {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

export function currentMojangArch(): string {
  if (process.arch === 'arm64') return 'arm64';
  if (process.arch === 'ia32') return 'x86';
  return 'x64';
}

export function isRuleAllowed(
  rules?: MinecraftLibraryRule[],
  osName = currentMojangOsName(),
  arch = currentMojangArch()
): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (rule.features && Object.keys(rule.features).length > 0) continue;
    const matchesOs = !rule.os?.name || rule.os.name === osName;
    const matchesArch = !rule.os?.arch || rule.os.arch === arch;
    if (matchesOs && matchesArch) {
      allowed = rule.action === 'allow';
    }
  }
  return allowed;
}

export function mavenCoordsToRelativePath(coords: string): string {
  const [group, artifact, versionAndExt, classifier] = coords.split(':');
  let version = versionAndExt || '';
  let ext = 'jar';
  if (version.includes('@')) {
    const [v, e] = version.split('@');
    version = v;
    ext = e || 'jar';
  }
  const groupPath = group.replace(/\./g, '/');
  const suffix = classifier ? `-${classifier.split('@')[0]}` : '';
  if (classifier && classifier.includes('@')) {
    ext = classifier.split('@')[1] || ext;
  }
  return `${groupPath}/${artifact}/${version}/${artifact}-${version}${suffix}.${ext}`;
}

export function libraryArtifactKey(coords: string): string {
  const [group, artifact, versionAndExt = '', classifier = ''] = coords.split(':');
  const cleanClassifier = classifier.split('@')[0];
  const ext = versionAndExt.includes('@') ? versionAndExt.split('@')[1] : 'jar';
  return `${group}:${artifact}:${cleanClassifier}:${ext}`;
}

export function dedupeLibraries(
  layers: MinecraftLibraryEntry[][],
  osName = currentMojangOsName(),
  arch = currentMojangArch()
): MinecraftLibraryEntry[] {
  const byKey = new Map<string, MinecraftLibraryEntry>();
  for (const layer of layers) {
    for (const lib of layer) {
      if (!isRuleAllowed(lib.rules, osName, arch)) continue;
      byKey.set(libraryArtifactKey(lib.name), lib);
    }
  }
  return Array.from(byKey.values());
}

function flattenArgList(items: Array<string | { rules?: MinecraftLibraryRule[]; value: string | string[] }>): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (typeof item === 'string') {
      out.push(item);
      continue;
    }
    if (!isRuleAllowed(item.rules)) continue;
    if (Array.isArray(item.value)) out.push(...item.value);
    else out.push(item.value);
  }
  return out;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetchWithRetry(url);
  if (!res.ok) {
    throw new Error(`Falha ao baixar metadados (${res.status}): ${url}`);
  }
  return (await res.json()) as T;
}

interface VerifiedCacheEntry {
  size: number;
  mtimeMs: number;
  sha1: string;
}

type VerifiedCacheMap = Record<string, VerifiedCacheEntry>;

function loadVerifiedCache(cachePath: string): VerifiedCacheMap {
  try {
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return parsed as VerifiedCacheMap;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  return {};
}

function saveVerifiedCache(cachePath: string, cache: VerifiedCacheMap): void {
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const tmp = `${cachePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache), 'utf8');
    fs.renameSync(tmp, cachePath);
  } catch {
    // ignore cache persistence failure
  }
}

async function fileMatchesVerifiedAsync(
  filePath: string,
  expectedSha1?: string,
  expectedSize?: number,
  cache?: VerifiedCacheMap,
  onCacheWrite?: () => void
): Promise<boolean> {
  let st: fs.Stats;
  try {
    st = await fs.promises.stat(filePath);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  if (expectedSize !== undefined && st.size !== expectedSize) return false;
  if (!expectedSha1) return true;

  const expectedLower = expectedSha1.toLowerCase();
  const cached = cache?.[filePath];
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs && cached.sha1 === expectedLower) {
    return true;
  }

  const data = await fs.promises.readFile(filePath);
  const actual = crypto.createHash('sha1').update(data).digest('hex').toLowerCase();
  if (actual === expectedLower) {
    if (cache) {
      cache[filePath] = { size: st.size, mtimeMs: st.mtimeMs, sha1: actual };
      onCacheWrite?.();
    }
    return true;
  }
  return false;
}

async function downloadFile(
  task: DownloadTask,
  cache?: VerifiedCacheMap,
  onCacheWrite?: () => void
): Promise<void> {
  if (await fileMatchesVerifiedAsync(task.destPath, task.sha1, task.size, cache, onCacheWrite)) return;
  await fs.promises.mkdir(path.dirname(task.destPath), { recursive: true });
  const res = await fetchWithRetry(task.url, { timeoutMs: 30_000, attempts: 3 });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao baixar ${task.url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = crypto.createHash('sha1').update(buf).digest('hex').toLowerCase();
  if (task.sha1 && actual !== task.sha1.toLowerCase()) {
    throw new Error(`SHA-1 inválido para ${path.basename(task.destPath)}`);
  }
  const tmp = `${task.destPath}.part`;
  await fs.promises.writeFile(tmp, buf);
  await fs.promises.rename(tmp, task.destPath);
  if (cache) {
    try {
      const st = await fs.promises.stat(task.destPath);
      cache[task.destPath] = { size: st.size, mtimeMs: st.mtimeMs, sha1: actual };
      onCacheWrite?.();
    } catch {
      // ignore stat failure
    }
  }
}

async function filterPendingDownloadTasks(
  tasks: DownloadTask[],
  cache: VerifiedCacheMap,
  onCacheWrite: () => void
): Promise<DownloadTask[]> {
  if (tasks.length === 0) return [];
  const keepFlags = new Array<boolean>(tasks.length);
  let index = 0;
  const workerCount = Math.min(32, tasks.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const i = index++;
        if (i >= tasks.length) break;
        const task = tasks[i];
        const ok = await fileMatchesVerifiedAsync(task.destPath, task.sha1, task.size, cache, onCacheWrite);
        keepFlags[i] = !ok;
      }
    })
  );
  return tasks.filter((_, i) => keepFlags[i]);
}

async function runDownloadPool(
  tasks: DownloadTask[],
  concurrency: number,
  onProgress?: (done: number, total: number, currentLabel: string) => void,
  cache?: VerifiedCacheMap,
  onCacheWrite?: () => void
): Promise<void> {
  if (tasks.length === 0) return;
  let index = 0;
  let completed = 0;
  let lastEmitMs = 0;
  const total = tasks.length;

  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (true) {
      const i = index++;
      if (i >= tasks.length) break;
      const task = tasks[i];
      try {
        await downloadFile(task, cache, onCacheWrite);
      } catch (err) {
        if (!task.optional) throw err;
      }
      completed++;
      const now = Date.now();
      if (completed === total || now - lastEmitMs >= 60) {
        lastEmitMs = now;
        onProgress?.(completed, total, task.label || path.basename(task.destPath));
      }
    }
  });
  await Promise.all(workers);
}

function isValidCachedMcMeta(parsed: unknown, minecraftVersion: string): parsed is MinecraftVersionMeta {
  const m = parsed as Partial<MinecraftVersionMeta> | null;
  return Boolean(
    m &&
      m.id === minecraftVersion &&
      typeof m.mainClass === 'string' &&
      m.downloads?.client?.url &&
      m.assetIndex?.id &&
      m.assetIndex?.url &&
      Array.isArray(m.libraries)
  );
}

export async function loadOrFetchMinecraftMeta(
  versionsDir: string,
  minecraftVersion: string
): Promise<MinecraftVersionMeta> {
  const mcVersionDir = path.join(versionsDir, minecraftVersion);
  fs.mkdirSync(mcVersionDir, { recursive: true });
  const mcJsonPath = path.join(mcVersionDir, `${minecraftVersion}.json`);

  if (fs.existsSync(mcJsonPath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(mcJsonPath, 'utf8'));
      if (isValidCachedMcMeta(cached, minecraftVersion)) {
        return cached;
      }
    } catch {
      // Corrupt cache; fall through to fresh manifest fetch
    }
  }

  const versionManifest = await fetchJson<{ versions: Array<{ id: string; url: string }> }>(
    'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
  );
  const mcEntry = versionManifest.versions.find((v) => v.id === minecraftVersion);
  if (!mcEntry) {
    throw new Error(`Versão Minecraft ${minecraftVersion} não encontrada no manifesto Mojang.`);
  }

  const mcMeta = await fetchJson<MinecraftVersionMeta>(mcEntry.url);
  fs.writeFileSync(mcJsonPath, JSON.stringify(mcMeta, null, 2));
  return mcMeta;
}

export async function prepareMinecraftAndForge(params: {
  dataDir: string;
  instanceDir: string;
  minecraftVersion: string;
  forgeVersion: string;
  javaBinaryPath: string;
  onStatus: (phase: 'resolving_meta' | 'downloading_files', message: string, current?: number, total?: number) => void;
}): Promise<PreparedMinecraftLaunchData> {
  const { dataDir, instanceDir, minecraftVersion, forgeVersion, javaBinaryPath, onStatus } = params;
  const librariesDir = path.join(dataDir, 'libraries');
  const assetsDir = path.join(dataDir, 'assets');
  const versionsDir = path.join(dataDir, 'versions');
  const nativesDir = path.join(instanceDir, 'natives');

  fs.mkdirSync(librariesDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(versionsDir, { recursive: true });
  fs.mkdirSync(nativesDir, { recursive: true });
  fs.mkdirSync(path.join(instanceDir, 'mods'), { recursive: true });

  onStatus('resolving_meta', `Verificando metadados Minecraft (${minecraftVersion}) e Forge (${forgeVersion})...`);

  const verifiedCachePath = path.join(versionsDir, '.tenkaichi-verified-cache.json');
  const verifiedCache = loadVerifiedCache(verifiedCachePath);
  let cacheDirty = false;
  const markCacheDirty = () => {
    cacheDirty = true;
  };

  // 1. Official Mojang Version Manifest (uses local cache first so offline/flaky DNS still boots)
  const mcMeta = await loadOrFetchMinecraftMeta(versionsDir, minecraftVersion);
  const minecraftJarPath = path.join(versionsDir, minecraftVersion, `${minecraftVersion}.jar`);
  await downloadFile(
    {
      url: mcMeta.downloads.client.url,
      sha1: mcMeta.downloads.client.sha1,
      size: mcMeta.downloads.client.size,
      destPath: minecraftJarPath,
      label: `minecraft-${minecraftVersion}.jar`,
    },
    verifiedCache,
    markCacheDirty
  );

  // 2. Official Forge Installer (--installClient into dataDir)
  const forgeCoordsVersion = `${minecraftVersion}-${forgeVersion}`;
  const forgeVersionId = `${minecraftVersion}-forge-${forgeVersion}`;
  const forgeJsonPath = path.join(versionsDir, forgeVersionId, `${forgeVersionId}.json`);
  const forgeMarkerPath = path.join(versionsDir, forgeVersionId, '.tenkaichi-forge-complete');
  const forgePatchedClientJar = path.join(
    librariesDir,
    'net',
    'minecraftforge',
    'forge',
    forgeCoordsVersion,
    `forge-${forgeCoordsVersion}-client.jar`
  );
  const forgeAlreadyInstalled =
    fs.existsSync(forgeJsonPath) &&
    (fs.existsSync(forgeMarkerPath) || fs.existsSync(forgePatchedClientJar));

  if (!forgeAlreadyInstalled) {
    const profilesPath = path.join(dataDir, 'launcher_profiles.json');
    if (!fs.existsSync(profilesPath)) {
      fs.writeFileSync(profilesPath, JSON.stringify({ profiles: {} }, null, 2), 'utf8');
    }
    const installerPath = path.join(dataDir, 'tmp', `forge-${forgeCoordsVersion}-installer.jar`);
    const installerUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${forgeCoordsVersion}/forge-${forgeCoordsVersion}-installer.jar`;
    onStatus('downloading_files', `Baixando instalador oficial Forge ${forgeCoordsVersion}...`, 0, 1);
    await downloadFile({ url: installerUrl, destPath: installerPath, label: path.basename(installerPath) });

    onStatus('resolving_meta', `Instalando Forge ${forgeVersionId} (bibliotecas e patches)...`);
    await runForgeInstaller(javaBinaryPath, installerPath, dataDir, (line) => {
      if (line.includes('Patching') || line.includes('Downloading') || line.includes('Building') || line.includes('Successfully')) {
        onStatus('resolving_meta', `Forge: ${line.slice(0, 75)}`);
      }
    });
    fs.mkdirSync(path.dirname(forgeMarkerPath), { recursive: true });
    fs.writeFileSync(forgeMarkerPath, String(Date.now()), 'utf8');
    try {
      fs.unlinkSync(installerPath);
    } catch {
      // ignore cleanup failure
    }
  }

  if (!fs.existsSync(forgeJsonPath)) {
    throw new Error(`Perfil Forge não gerado em ${forgeJsonPath}`);
  }

  const forgeMeta = JSON.parse(fs.readFileSync(forgeJsonPath, 'utf8')) as {
    id: string;
    mainClass: string;
    libraries: MinecraftLibraryEntry[];
    arguments?: {
      jvm?: Array<string | { rules?: MinecraftLibraryRule[]; value: string | string[] }>;
      game?: Array<string | { rules?: MinecraftLibraryRule[]; value: string | string[] }>;
    };
  };

  // 3. Merge & deduplicate Mojang + Forge libraries + download missing assets
  const osName = currentMojangOsName();
  const arch = currentMojangArch();
  const resolvedLibs = dedupeLibraries([mcMeta.libraries, forgeMeta.libraries], osName, arch);

  const downloadTasks: DownloadTask[] = [];
  const classpathSet = new Set<string>();
  const nativeJarPaths: string[] = [];

  for (const lib of resolvedLibs) {
    if (lib.downloads?.artifact?.url) {
      const rel = lib.downloads.artifact.path || mavenCoordsToRelativePath(lib.name);
      const dest = path.join(librariesDir, rel);
      downloadTasks.push({
        url: lib.downloads.artifact.url,
        sha1: lib.downloads.artifact.sha1,
        size: lib.downloads.artifact.size,
        destPath: dest,
        label: path.basename(dest),
      });
      if (rel.includes('natives-')) {
        nativeJarPaths.push(dest);
      } else {
        classpathSet.add(dest);
      }
    } else if (lib.name) {
      const rel = mavenCoordsToRelativePath(lib.name);
      const dest = path.join(librariesDir, rel);
      if (fs.existsSync(dest)) {
        if (rel.includes('natives-')) nativeJarPaths.push(dest);
        else classpathSet.add(dest);
      }
    }

    if (lib.natives && lib.downloads?.classifiers) {
      const classifierKey = lib.natives[osName]?.replace('${arch}', process.arch === 'x64' ? '64' : '32');
      if (classifierKey && lib.downloads.classifiers[classifierKey]) {
        const clf = lib.downloads.classifiers[classifierKey];
        const rel = clf.path || mavenCoordsToRelativePath(lib.name);
        const dest = path.join(librariesDir, rel);
        downloadTasks.push({
          url: clf.url,
          sha1: clf.sha1,
          size: clf.size,
          destPath: dest,
          label: path.basename(dest),
        });
        nativeJarPaths.push(dest);
      }
    }
  }

  const assetIndexPath = path.join(assetsDir, 'indexes', `${mcMeta.assetIndex.id}.json`);
  await downloadFile(
    {
      url: mcMeta.assetIndex.url,
      sha1: mcMeta.assetIndex.sha1,
      destPath: assetIndexPath,
      label: `asset-index-${mcMeta.assetIndex.id}.json`,
    },
    verifiedCache,
    markCacheDirty
  );

  const assetIndexData = JSON.parse(fs.readFileSync(assetIndexPath, 'utf8')) as {
    objects: Record<string, { hash: string; size: number }>;
  };

  for (const [, obj] of Object.entries(assetIndexData.objects)) {
    const prefix = obj.hash.slice(0, 2);
    const dest = path.join(assetsDir, 'objects', prefix, obj.hash);
    if (!fs.existsSync(dest)) {
      downloadTasks.push({
        url: `https://resources.download.minecraft.net/${prefix}/${obj.hash}`,
        sha1: obj.hash,
        size: obj.size,
        destPath: dest,
        label: `asset ${obj.hash.slice(0, 8)}`,
        optional: true,
      });
    }
  }

  const pendingTasks = await filterPendingDownloadTasks(downloadTasks, verifiedCache, markCacheDirty);
  if (pendingTasks.length > 0) {
    onStatus('downloading_files', `Baixando ${pendingTasks.length} arquivos...`, 0, pendingTasks.length);
    await runDownloadPool(
      pendingTasks,
      24,
      (done, total, label) => {
        onStatus('downloading_files', `Baixando ${label} (${done}/${total})`, done, total);
      },
      verifiedCache,
      markCacheDirty
    );
  }

  if (cacheDirty) {
    saveVerifiedCache(verifiedCachePath, verifiedCache);
  }

  // Extract platform natives only when native jars changed or natives folder is empty
  const nativeSig = nativeJarPaths
    .filter((p) => fs.existsSync(p))
    .map((p) => `${path.basename(p)}:${fs.statSync(p).size}`)
    .sort()
    .join('|');
  const nativesStampPath = path.join(nativesDir, '.tenkaichi-natives-stamp');
  const existingNativesStamp = fs.existsSync(nativesStampPath)
    ? fs.readFileSync(nativesStampPath, 'utf8')
    : '';
  const hasExtractedNatives = fs.readdirSync(nativesDir).some((f) => !f.startsWith('.tenkaichi-'));

  if (nativeSig && (existingNativesStamp !== nativeSig || !hasExtractedNatives)) {
    for (const nativeJar of nativeJarPaths) {
      if (!fs.existsSync(nativeJar)) continue;
      try {
        const zip = new AdmZip(nativeJar);
        for (const entry of zip.getEntries()) {
          if (entry.isDirectory) continue;
          if (entry.entryName.startsWith('META-INF/')) continue;
          if (!/\.(so|dll|dylib)(\.\d+)*$/i.test(entry.entryName)) continue;
          const outPath = path.join(nativesDir, path.basename(entry.entryName));
          if (!fs.existsSync(outPath)) {
            fs.writeFileSync(outPath, entry.getData());
          }
        }
      } catch {
        // ignore non-native jars
      }
    }
    fs.writeFileSync(nativesStampPath, nativeSig, 'utf8');
  }

  const mcJvmArgs = flattenArgList(mcMeta.arguments?.jvm || []);
  const forgeJvmArgs = flattenArgList(forgeMeta.arguments?.jvm || []);
  const mcGameArgs = flattenArgList(mcMeta.arguments?.game || []);
  const forgeGameArgs = flattenArgList(forgeMeta.arguments?.game || []);

  return {
    mainClass: forgeMeta.mainClass,
    classpath: Array.from(classpathSet),
    nativesDir,
    assetsDir,
    assetIndexId: mcMeta.assetIndex.id,
    minecraftJarPath,
    librariesDir,
    versionName: forgeVersionId,
    jvmArgsTemplate: [...mcJvmArgs, ...forgeJvmArgs],
    gameArgsTemplate: [...mcGameArgs, ...forgeGameArgs],
  };
}
