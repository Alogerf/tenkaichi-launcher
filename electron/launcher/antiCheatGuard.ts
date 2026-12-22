import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const FORBIDDEN_PROCESS_TOKENS = [
  'cheatengine',
  'cheat engine',
  'ce-x86_64',
  'artmoney',
  'wemod',
  'processhacker',
  'systeminformer',
  'x64dbg',
  'x32dbg',
  'ollydbg',
  'scylla',
  'gameconqueror',
  'scanmem',
  'speedgear',
  'speedhack',
];

export async function detectForbiddenCheatProcess(): Promise<string | null> {
  try {
    let stdout = '';
    if (process.platform === 'win32') {
      const res = await execFileAsync('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 2000, windowsHide: true });
      stdout = res.stdout || '';
    } else if (process.platform === 'linux' || process.platform === 'darwin') {
      const res = await execFileAsync('ps', ['-eo', 'comm='], { timeout: 2000 });
      stdout = res.stdout || '';
    } else {
      return null;
    }

    const lines = stdout.split(/\r?\n/);
    for (const line of lines) {
      const normalized = line.toLowerCase();
      for (const token of FORBIDDEN_PROCESS_TOKENS) {
        if (normalized.includes(token)) {
          return token;
        }
      }
    }
  } catch {
    // Non-fatal if OS process list command is unavailable
  }
  return null;
}

export function startCheatProcessMonitor(onDetected: (procName: string) => void, intervalMs = 5000): () => void {
  let stopped = false;
  const timer = setInterval(async () => {
    if (stopped) return;
    const hit = await detectForbiddenCheatProcess();
    if (!stopped && hit) {
      stopped = true;
      clearInterval(timer);
      onDetected(hit);
    }
  }, intervalMs);

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
