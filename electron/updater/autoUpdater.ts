import { app, BrowserWindow, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateStatusEvent } from '../../shared/types';

let initialized = false;
let silentCheckInProgress = false;
let updateDownloaded = false;
let fallbackDownloadUrl: string | null = null;
let fallbackVersion: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;
const UPDATE_POLL_INTERVAL_MS = 3 * 60 * 1000;
const GITHUB_LATEST_API = 'https://api.github.com/repos/Alogerf/tenkaichi-launcher/releases/latest';

export interface AutoUpdaterHooks {
  isGameRunning?: () => boolean;
  stopGameAndWait?: () => Promise<void>;
}

export function isLauncherUpdateDownloaded(): boolean {
  return updateDownloaded;
}

export function hasPendingLauncherUpdate(): boolean {
  return updateDownloaded || fallbackDownloadUrl !== null;
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

function canPromptUser(win: BrowserWindow | null, hooks?: AutoUpdaterHooks): boolean {
  const launcherVisible = win !== null && !win.isDestroyed() && win.isVisible();
  const runningOwnedGame = hooks?.isGameRunning?.() === true;
  return launcherVisible || runningOwnedGame;
}

async function fetchGitHubLatestRelease(): Promise<{ version: string; downloadUrl: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GITHUB_LATEST_API, {
      headers: {
        'User-Agent': 'TenkaichiLauncher',
        Accept: 'application/vnd.github+json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const version = (data.tag_name || '').replace(/^v/i, '').trim();
    if (!version) return null;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const targetAsset = assets.find((a) => {
      const name = (a.name || '').toLowerCase();
      if (process.platform === 'win32') return name.startsWith('tenkaichi-setup-') && name.endsWith('.exe');
      if (process.platform === 'linux') return name.startsWith('tenkaichi-') && name.endsWith('.appimage');
      return false;
    });
    const downloadUrl = targetAsset?.browser_download_url || data.html_url || '';
    if (!downloadUrl) return null;
    return { version, downloadUrl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function initAutoUpdater(
  getWindow: () => BrowserWindow | null,
  onLog: (msg: string) => void,
  hooks?: AutoUpdaterHooks
): void {
  if (initialized) return;
  initialized = true;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  const send = (ev: UpdateStatusEvent) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('tenkaichi:updateStatus', ev);
    }
  };

  autoUpdater.on('checking-for-update', () => {
    send({ phase: 'checking', message: 'Verificando atualizações...' });
  });

  autoUpdater.on('update-available', (info) => {
    onLog(`update-available: ${info.version}`);
    send({
      phase: 'available',
      version: info.version,
      message: `Nova versão ${info.version} encontrada. Baixando...`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    send({ phase: 'not-available', message: 'Você já está na versão mais recente.' });
  });

  autoUpdater.on('download-progress', (prog) => {
    send({
      phase: 'downloading',
      percent: Math.round(prog.percent || 0),
      message: `Baixando atualização (${Math.round(prog.percent || 0)}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true;
    fallbackDownloadUrl = null;
    fallbackVersion = null;
    onLog(`update-downloaded: ${info.version}`);
    const win = getWindow();
    // Strict guard: never wake/open a closed or hidden launcher unless its own game is running
    if (!canPromptUser(win, hooks)) {
      return;
    }
    if (win && !win.isDestroyed() && (hooks?.isGameRunning?.() || win.isVisible())) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    send({
      phase: 'downloaded',
      version: info.version,
      percent: 100,
      message: 'Nova atualização disponível! A host será reiniciada em breve.',
    });
  });

  autoUpdater.on('error', (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    onLog(`autoUpdater error: ${msg}`);
    const wasSilent = silentCheckInProgress;
    silentCheckInProgress = false;

    void (async () => {
      const latest = await fetchGitHubLatestRelease();
      const win = getWindow();
      if (latest) {
        if (compareVersions(latest.version, app.getVersion()) > 0) {
          fallbackVersion = latest.version;
          fallbackDownloadUrl = latest.downloadUrl;
          onLog(`autoUpdater fallback found newer version: ${latest.version}`);
          if (!canPromptUser(win, hooks)) return;
          if (win && !win.isDestroyed() && (hooks?.isGameRunning?.() || win.isVisible())) {
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
          }
          send({
            phase: 'downloaded',
            version: latest.version,
            percent: 100,
            message: 'Nova atualização disponível! A host será reiniciada em breve.',
          });
          return;
        }
        send({
          phase: 'not-available',
          message: 'Você já está na versão mais recente.',
        });
        return;
      }
      if (wasSilent) {
        send({ phase: 'idle' });
        return;
      }
      send({
        phase: 'error',
        message: 'Sem conexão para verificar atualizações.',
      });
    })();
  });

  if (app.isPackaged) {
    setTimeout(() => {
      const win = getWindow();
      if (canPromptUser(win, hooks)) {
        void checkForLauncherUpdates(false);
      }
    }, 4000);
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        const win = getWindow();
        if (canPromptUser(win, hooks)) {
          void checkForLauncherUpdates(false);
        }
      }, UPDATE_POLL_INTERVAL_MS);
    }
  }
}

export async function checkForLauncherUpdates(
  manual = true
): Promise<{ started: boolean; message?: string }> {
  if (!app.isPackaged) {
    return { started: false, message: 'Auto-update ativo apenas no app empacotado.' };
  }
  silentCheckInProgress = !manual;
  try {
    await autoUpdater.checkForUpdates();
    return { started: true };
  } catch {
    if (!manual) {
      silentCheckInProgress = false;
      return { started: false };
    }
    return { started: false, message: 'Sem conexão para verificar atualizações.' };
  }
}

export function quitAndInstallUpdate(): void {
  if (updateDownloaded && app.isPackaged) {
    autoUpdater.quitAndInstall(true, true);
    return;
  }
  if (fallbackDownloadUrl) {
    void shell.openExternal(fallbackDownloadUrl);
    return;
  }
  void fallbackVersion;
}
