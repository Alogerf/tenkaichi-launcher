import { app, BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateStatusEvent } from '../../shared/types';

let initialized = false;
let silentCheckInProgress = false;

export function initAutoUpdater(
  getWindow: () => BrowserWindow | null,
  onLog: (msg: string) => void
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
    onLog(`update-downloaded: ${info.version}`);
    send({
      phase: 'downloaded',
      version: info.version,
      percent: 100,
      message: `Versão ${info.version} pronta para instalar.`,
    });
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
    autoUpdater.quitAndInstall(false, true);
  }
}
