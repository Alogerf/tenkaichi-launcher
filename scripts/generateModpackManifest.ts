import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MODS_DIR = path.join(ROOT, 'bundled-pack', 'mods');
const OUT_DIR = path.join(ROOT, 'release');
const ASSETS_DIR = path.join(OUT_DIR, 'mods');
const OUT_FILE = path.join(OUT_DIR, 'modpack-manifest.json');
const DOWNLOADS_OUT = '/home/alogerf/Downloads/Tenkaichi/modpack-manifest.json';
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'tenkaichi.config.json'), 'utf8')) as {
  updates?: { githubOwner?: string; githubRepo?: string };
};

const owner = CFG.updates?.githubOwner || 'alogerf';
const repo = CFG.updates?.githubRepo || 'tenkaichi-launcher';
const baseUrl = `https://github.com/${owner}/${repo}/releases/latest/download`;

const files = fs
  .readdirSync(MODS_DIR)
  .filter((f) => f.endsWith('.jar'))
  .sort();

const mods = files.map((fileName) => {
  const full = path.join(MODS_DIR, fileName);
  const data = fs.readFileSync(full);
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  // hash no nome do arquivo publicado: jar novo não troca o de quem ainda está com a lista antiga
  const asset = fileName.replace(/\.jar$/, `-${sha256.slice(0, 12)}.jar`);
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.copyFileSync(full, path.join(ASSETS_DIR, asset));
  return {
    fileName,
    size: data.byteLength,
    sha256,
    url: `${baseUrl}/${encodeURIComponent(asset)}`,
  };
});

const manifest = {
  version: PKG.version,
  generatedAt: new Date().toISOString(),
  mods,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(manifest, null, 2), 'utf8');
if (fs.existsSync(path.dirname(DOWNLOADS_OUT))) {
  fs.writeFileSync(DOWNLOADS_OUT, JSON.stringify(manifest, null, 2), 'utf8');
}
console.log(`Generated ${OUT_FILE} (${mods.length} mods)`);
