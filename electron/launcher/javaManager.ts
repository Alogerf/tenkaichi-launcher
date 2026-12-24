import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import AdmZip from 'adm-zip';
import { fetchWithRetry } from '../network/httpClient';

export interface JavaProbeResult {
  found: boolean;
  path: string;
  version: string;
  major: number;
  vendor: string;
}

const execFileAsync = promisify(execFile);

export function parseJavaVersionOutput(stderrOrStdout: string): { version: string; major: number; vendor: string } {
  const versionMatch = stderrOrStdout.match(/version\s+"([^"]+)"/i);
  const rawVersion = versionMatch ? versionMatch[1] : 'unknown';
  let major = 0;
  if (rawVersion.startsWith('1.')) {
    const parts = rawVersion.split('.');
    major = Number(parts[1]) || 0;
  } else {
    const first = rawVersion.split(/[._+-]/)[0];
    major = Number(first) || 0;
  }
  const vendorLine = stderrOrStdout
    .split(/\r?\n/)
    .find((l) => /Runtime Environment|VM|OpenJDK|Temurin|Microsoft|Oracle/i.test(l));
  return {
    version: rawVersion,
    major,
    vendor: vendorLine ? vendorLine.trim() : 'Java',
  };
}

export async function probeJavaBinary(javaExe: string): Promise<JavaProbeResult | null> {
  if (!javaExe || !fs.existsSync(javaExe)) return null;
  try {
    const { stdout, stderr } = await execFileAsync(javaExe, ['-version'], { timeout: 5000 });
    const combined = `${stderr || ''}\n${stdout || ''}`;
    const parsed = parseJavaVersionOutput(combined);
    return {
      found: true,
      path: javaExe,
      version: parsed.version,
      major: parsed.major,
      vendor: parsed.vendor,
    };
  } catch {
    return null;
  }
}

export async function detectJavaInstallations(dataDir: string): Promise<JavaProbeResult[]> {
  const candidates = new Set<string>();
  const exeName = process.platform === 'win32' ? 'java.exe' : 'java';

  const managedDir = path.join(dataDir, 'java');
  if (fs.existsSync(managedDir)) {
    for (const entry of fs.readdirSync(managedDir)) {
      candidates.add(path.join(managedDir, entry, 'bin', exeName));
    }
  }

  if (process.env.JAVA_HOME) {
    candidates.add(path.join(process.env.JAVA_HOME, 'bin', exeName));
  }

  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir) candidates.add(path.join(dir, exeName));
  }

  if (process.platform === 'linux') {
    const roots = [
      '/usr/lib/jvm',
    ];
    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      for (const entry of fs.readdirSync(root)) {
        candidates.add(path.join(root, entry, 'bin', 'java'));
      }
    }
  } else if (process.platform === 'win32') {
    const roots = [
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Microsoft',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Eclipse Adoptium'),
    ];
    for (const root of roots) {
      if (!root || !fs.existsSync(root)) continue;
      for (const entry of fs.readdirSync(root)) {
        candidates.add(path.join(root, entry, 'bin', 'java.exe'));
      }
    }
  }

  const results: JavaProbeResult[] = [];
  const seenResolved = new Set<string>();
  for (const candidate of candidates) {
    try {
      const real = fs.existsSync(candidate) ? fs.realpathSync(candidate) : '';
      if (!real || seenResolved.has(real)) continue;
      seenResolved.add(real);
      const probe = await probeJavaBinary(candidate);
      if (probe) results.push(probe);
    } catch {
      // ignore invalid path
    }
  }

  return results.sort((a, b) => {
    // Prefer Java 17 first, then higher versions
    if (a.major === 17 && b.major !== 17) return -1;
    if (b.major === 17 && a.major !== 17) return 1;
    return b.major - a.major;
  });
}

export async function downloadAndInstallJava17(
  dataDir: string,
  onStatus?: (msg: string, percent?: number) => void
): Promise<JavaProbeResult> {
  const osName = process.platform === 'win32' ? 'windows' : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  const apiUrl = `https://api.adoptium.net/v3/binary/latest/17/ga/${osName}/${arch}/jre/hotspot/normal/eclipse`;

  // Segunda fonte para quando a API do Adoptium cai (403 "temporarily offline").
  const msArch = arch === 'aarch64' ? 'aarch64' : 'x64';
  const msUrl = `https://aka.ms/download-jdk/microsoft-jdk-17-${osName}-${msArch}.${osName === 'windows' ? 'zip' : 'tar.gz'}`;

  onStatus?.('Conectando ao servidor do Java 17...', 5);
  let res: Response | undefined;
  let failure = '';
  for (const url of [apiUrl, msUrl]) {
    try {
      res = await fetchWithRetry(url, { redirect: 'follow', timeoutMs: 15 * 60_000, attempts: 3 });
      if (res.ok && res.body) break;
      failure = `HTTP ${res.status}`;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
  }
  if (!res?.ok || !res.body) {
    throw new Error(`Falha ao baixar Java 17 (${failure}).`);
  }

  const totalBytes = Number(res.headers.get('content-length') || '0');
  const tmpDir = path.join(dataDir, 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const ext = process.platform === 'win32' ? 'zip' : 'tar.gz';
  const archivePath = path.join(tmpDir, `temurin17.${ext}`);

  const chunks: Buffer[] = [];
  let received = 0;
  const reader = res.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(Buffer.from(value));
      received += value.byteLength;
      if (totalBytes > 0) {
        const pct = Math.min(85, Math.round((received / totalBytes) * 85));
        onStatus?.(`Baixando Java 17 (${Math.round(received / 1024 / 1024)} MB)...`, pct);
      }
    }
  }
  fs.writeFileSync(archivePath, Buffer.concat(chunks));

  const installBase = path.join(dataDir, 'java');
  fs.mkdirSync(installBase, { recursive: true });
  const targetDir = path.join(installBase, 'temurin-17');
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });

  onStatus?.('Extraindo Java 17...', 90);
  if (process.platform === 'win32') {
    const zip = new AdmZip(archivePath);
    zip.extractAllTo(targetDir, true);
  } else {
    await execFileAsync('tar', ['-xzf', archivePath, '-C', targetDir, '--strip-components=1']);
  }

  try {
    fs.unlinkSync(archivePath);
  } catch {
    // ignore
  }

  const exeName = process.platform === 'win32' ? 'java.exe' : 'java';
  // Handle nested folder on Windows zip extraction
  let javaBin = path.join(targetDir, 'bin', exeName);
  if (!fs.existsSync(javaBin)) {
    const subdirs = fs.readdirSync(targetDir);
    for (const sub of subdirs) {
      const candidate = path.join(targetDir, sub, 'bin', exeName);
      if (fs.existsSync(candidate)) {
        javaBin = candidate;
        break;
      }
    }
  }

  const probe = await probeJavaBinary(javaBin);
  if (!probe) {
    throw new Error('Java 17 instalado, mas o binário não pôde ser validado.');
  }
  onStatus?.('Java 17 pronto!', 100);
  return probe;
}
