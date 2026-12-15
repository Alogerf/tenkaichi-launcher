import { app, BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateStatusEvent } from '../../shared/types';

let initialized = false;
let silentCheckInProgress = false;
let installScheduled = false;
let pollTimer: NodeJS.Timeout | null = null;
const UPDATE_POLL_INTERVAL_MS = 3 * 60 * 1000;

export interface AutoUpdaterHooks {
  isGameRunning?: () => boolean;
  stopGameAndWait?: () => Promise<void>;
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
    onLog(`update-downloaded: ${info.version} (forced install in 5s)`);
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    send({
      phase: 'downloaded',
      version: info.version,
      percent: 100,
      message: `Atualização obrigatória v${info.version} baixada! Reiniciando em 5s...`,
    });
    if (!installScheduled && app.isPackaged) {
      installScheduled = true;
      setTimeout(() => {
        void (async () => {
          try {
            if (hooks?.isGameRunning?.()) {
              onLog('update-downloaded: closing active game before installing update');
              send({
                phase: 'downloaded',
                version: info.version,
                percent: 100,
                message: `Fechando jogo para instalar v${info.version}...`,
              });
              await hooks.stopGameAndWait?.();
            }
          } finally {
            autoUpdater.quitAndInstall(true, true);
          }
        })();
      }, 5000);
    }
  });

  autoUpdater.on('error', (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    onLog(`autoUpdater error: ${msg}`);
    if (silentCheckInProgress) {
      silentCheckInProgress = false;
      send({ phase: 'idle' });
      return;
    }
    send({
      phase: 'error',
      message: 'Não foi possível verificar atualizações agora.',
    });
  });

  if (app.isPackaged) {
    setTimeout(() => {
      void checkForLauncherUpdates(false);
    }, 4000);
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        void checkForLauncherUpdates(false);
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
    return { started: false, message: 'Não foi possível verificar atualizações agora.' };
  }
}

export function quitAndInstallUpdate(): void {
  if (app.isPackaged) {
    autoUpdater.quitAndInstall(true, true);
  }
}
