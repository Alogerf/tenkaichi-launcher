import { app, BrowserWindow, clipboard, ipcMain, net, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LauncherSettings, TenkaichiConfig } from '../shared/types';
import { AccountStore } from './auth/accountStore';
import {
  CloudAuthError,
  cloudChangePassword,
  cloudConfirmEmailChange,
  cloudConfirmPasswordResetCode,
  cloudDeleteAccount,
  cloudGetAccountSecurityStatus,
  cloudLinkAccountEmail,
  cloudLoginAccount,
  cloudRegisterAccount,
  cloudRequestEmailChange,
  cloudRequestPasswordResetCode,
  cloudToggleTwoFactor,
  cloudVerifyTwoFactorLogin,
} from './auth/cloudAuth';
import { LocalVault } from './auth/localVault';
import { pollDeviceCodeToMinecraft, startDeviceCodeFlow } from './auth/microsoft';
import { resolveBundledPackDir, syncBundledPackAsync } from './launcher/bundledPackSync';
import { GameRunner } from './launcher/gameRunner';
import { hasPendingModpackUpdate, syncRemoteModpack } from './launcher/modpackUpdater';
import { pingMinecraftServer } from './network/serverPing';
import { checkForLauncherUpdates, hasPendingLauncherUpdate, initAutoUpdater, quitAndInstallUpdate } from './updater/autoUpdater';
import { setSystemFetch } from './network/httpClient';

let mainWindow: BrowserWindow | null = null;
let msaAbortController: AbortController | null = null;

function getDataDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || app.getPath('appData'), 'TenkaichiLauncher');
  }
  return path.join(os.homedir(), '.local', 'share', 'TenkaichiLauncher');
}

function loadAppConfig(): TenkaichiConfig {
  const candidates = [
    path.join(app.getAppPath(), 'config', 'tenkaichi.config.json'),
    path.join(__dirname, '..', '..', 'config', 'tenkaichi.config.json'),
    path.join(process.cwd(), 'config', 'tenkaichi.config.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return JSON.parse(fs.readFileSync(candidate, 'utf8')) as TenkaichiConfig;
    }
  }
  return {
    appName: 'Tenkaichi',
    subtitle: 'O futuro dos guerreiros.',
    minecraftVersion: '1.20.1',
    forgeVersion: '47.4.10',
    lwjglVersion: '3.3.1',
    server: {
      name: 'Tenkaichi DMZ',
      host: 'sd-br9.blazebr.com',
      port: 25693,
      maxPlayers: 1000,
    },
    msaClientId: 'e7466207-be8c-4bee-b197-f640a5b91858',
    authApiUrl: 'https://tenkaichi-auth-api.tenkaichi-zero-site.workers.dev',
    bridgeSecret: 'tenkaichi-launcher-bridge-2026-v1',
    links: {
      store: 'https://tenkaichi-zero.tenkaichi-zero-site.workers.dev/',
      portalUrl: 'https://tenkaichi-zero.tenkaichi-zero-site.workers.dev/',
      discord: 'https://discord.gg/HMCtUBus5q',
      wiki: 'https://wiki.tenkaichidmz.com.br',
      support: 'https://discord.gg/HMCtUBus5q',
    },
  };
}

class SettingsStore {
  private readonly filePath: string;
  private settings: LauncherSettings;
  private readonly defaults: LauncherSettings;

  constructor(dataDir: string, config: TenkaichiConfig) {
    this.filePath = path.join(dataDir, 'settings.json');
    const defaults: LauncherSettings = {
      memoryMb: os.totalmem() > 3584 * 1024 * 1024 ? 3072 : 1536,
      javaPath: '',
      instanceDir: path.join(dataDir, 'instances', 'tenkaichi'),
      jvmArgs: '',
      serverHost: config.server.host,
      serverPort: config.server.port,
      autoConnectServer: false,
      windowWidth: 1280,
      windowHeight: 720,
      bridgeSecret: config.bridgeSecret,
      msaClientId: config.msaClientId,
    };
    this.defaults = defaults;

    if (fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<LauncherSettings>;
        this.settings = { ...defaults, ...parsed };
      } catch {
        this.settings = { ...defaults };
      }
    } else {
      this.settings = { ...defaults };
      this.save();
    }
  }

  get(): LauncherSettings {
    return { ...this.settings };
  }

  update(partial: Partial<LauncherSettings>): LauncherSettings {
    this.settings = { ...this.settings, ...partial };
    this.save();
    return this.get();
  }

  /** Volta ao padrão; a pasta do jogo fica, para não baixar tudo de novo. */
  reset(): LauncherSettings {
    this.settings = { ...this.defaults, instanceDir: this.settings.instanceDir };
    this.save();
    return this.get();
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8');
  }
}

function appendLauncherLog(dataDir: string, message: string): void {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.appendFileSync(path.join(dataDir, 'launcher.log'), `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {
    // ignore logging failure
  }
}

function createWindow(dataDir: string): void {
  const iconCandidates = [
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.join(__dirname, '..', '..', 'build', 'icon.png'),
    path.join(__dirname, '..', '..', 'src', 'assets', 'app-icon.png'),
  ];
  const iconPath = iconCandidates.find((p) => fs.existsSync(p));

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#050912',
    frame: false,
    titleBarStyle: 'hidden',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    appendLauncherLog(dataDir, `did-fail-load (${code}) ${desc} at ${url}`);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (!process.env.VITE_DEV_SERVER_URL) {
    mainWindow.webContents.on('context-menu', (e) => e.preventDefault());
    mainWindow.webContents.on('before-input-event', (e, input) => {
      const key = input.key.toUpperCase();
      if (
        key === 'F12' ||
        ((input.control || input.meta) && input.shift && (key === 'I' || key === 'J' || key === 'C'))
      ) {
        e.preventDefault();
      }
    });
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');

app.whenReady().then(() => {
  setSystemFetch((url, init) => net.fetch(url, init));
  const dataDir = getDataDir();
  process.on('uncaughtException', (err) => {
    appendLauncherLog(dataDir, `uncaughtException: ${err.stack || err.message}`);
  });
  process.on('unhandledRejection', (reason) => {
    appendLauncherLog(dataDir, `unhandledRejection: ${String(reason)}`);
  });

  const config = loadAppConfig();
  const settingsStore = new SettingsStore(dataDir, config);
  const accountStore = new AccountStore(dataDir, safeStorage);
  const localVault = new LocalVault(dataDir, safeStorage);
  const gameRunner = new GameRunner();
  let lastLaunchRequest: { accountId: string; serverPassword: string } | null = null;
  let modpackAutoUpdateInProgress = false;
  let pendingModpackVersion: string | null = null;

  const stopGameAndWait = async (timeoutMs = 6000): Promise<void> => {
    if (!gameRunner.isRunning()) return;
    gameRunner.stop();
    const deadline = Date.now() + timeoutMs;
    while (gameRunner.isRunning() && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  const sendUpdateStatus = (ev: import('../shared/types').UpdateStatusEvent) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tenkaichi:updateStatus', ev);
    }
  };

  createWindow(dataDir);
  initAutoUpdater(
    () => mainWindow,
    (msg) => appendLauncherLog(dataDir, msg),
    {
      isGameRunning: () => gameRunner.isRunning(),
      stopGameAndWait: () => stopGameAndWait(6000),
    }
  );

  const instanceDir = settingsStore.get().instanceDir;
  const bundledDir = resolveBundledPackDir([path.join(app.getAppPath(), 'bundled-pack')]);
  const activePackSync: Promise<unknown> = fs.promises
    .mkdir(path.join(instanceDir, 'mods'), { recursive: true })
    .then(() => syncBundledPackAsync(instanceDir, bundledDir))
    .catch((err) => appendLauncherLog(dataDir, `syncBundledPackAsync error: ${String(err)}`));

  ipcMain.handle('tenkaichi:getConfig', () => config);
  ipcMain.handle('tenkaichi:getPlatform', () => ({
    platform: process.platform,
    arch: process.arch,
    dataDir,
  }));

  // Local Vault & Microsoft Accounts
  ipcMain.handle('tenkaichi:listAccounts', () => accountStore.listAccounts());
  ipcMain.handle(
    'tenkaichi:registerLocalAccount',
    async (_e, username: string, password: string, email?: string) => {
      if (config.authApiUrl) {
        try {
          const cloud = await cloudRegisterAccount(config.authApiUrl, username, password, email);
          const synced = localVault.syncCloudAccount(cloud.username, password);
          return accountStore.addOfflineAccount(synced.username, password);
        } catch (err) {
          if (err instanceof CloudAuthError) throw err;
          appendLauncherLog(
            dataDir,
            `register offline fallback: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
      const res = localVault.register(username, password);
      return accountStore.addOfflineAccount(res.username, password);
    }
  );
  ipcMain.handle('tenkaichi:loginLocalAccount', async (_e, username: string, password: string) => {
    if (config.authApiUrl) {
      try {
        const cloud = await cloudLoginAccount(config.authApiUrl, username, password);
        if (cloud.requires2fa && cloud.challengeId) {
          return {
            id: '',
            mode: 'offline' as const,
            username: username.trim(),
            uuid: '',
            active: false,
            createdAt: 0,
            lastUsedAt: 0,
            requires2fa: true,
            challengeId: cloud.challengeId,
            maskedEmail: cloud.maskedEmail || '***',
          };
        }
        const synced = localVault.syncCloudAccount(cloud.username, password);
        const acc = accountStore.addOfflineAccount(synced.username, password);
        return { ...acc, hasEmail: cloud.hasEmail, twoFactorEnabled: cloud.twoFactorEnabled };
      } catch (err) {
        if (err instanceof CloudAuthError) throw err;
        appendLauncherLog(
          dataDir,
          `login offline fallback: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    const res = localVault.login(username, password);
    return accountStore.addOfflineAccount(res.username, password);
  });
  ipcMain.handle(
    'tenkaichi:verifyTwoFactorLogin',
    async (_e, challengeId: string, username: string, password: string, code: string) => {
      if (!config.authApiUrl) {
        throw new Error('Verificação em 2 fatores indisponível neste ambiente.');
      }
      const cloud = await cloudVerifyTwoFactorLogin(config.authApiUrl, challengeId, code);
      const synced = localVault.syncCloudAccount(cloud.username || username, password);
      const acc = accountStore.addOfflineAccount(synced.username, password);
      return { ...acc, hasEmail: cloud.hasEmail, twoFactorEnabled: cloud.twoFactorEnabled };
    }
  );
  ipcMain.handle('tenkaichi:getAccountSecurityStatus', async () => {
    if (!config.authApiUrl) {
      throw new Error('Gerenciamento de conta indisponível neste ambiente.');
    }
    const active = accountStore.getActiveRecord();
    if (!active || active.mode !== 'offline') {
      throw new Error('Disponível apenas para contas locais conectadas.');
    }
    const storedPassword = accountStore.getDecryptedServerPassword(active.id);
    if (!storedPassword) {
      throw new Error('Faça login novamente para acessar as opções de segurança.');
    }
    return cloudGetAccountSecurityStatus(config.authApiUrl, active.username, storedPassword);
  });
  ipcMain.handle(
    'tenkaichi:requestEmailChange',
    async (_e, currentPassword: string, newEmail: string) => {
      if (!config.authApiUrl) {
        throw new Error('Alteração de e-mail indisponível neste ambiente.');
      }
      const active = accountStore.getActiveRecord();
      if (!active || active.mode !== 'offline') {
        throw new Error('Disponível apenas para contas locais conectadas.');
      }
      return cloudRequestEmailChange(config.authApiUrl, active.username, currentPassword, newEmail);
    }
  );
  ipcMain.handle(
    'tenkaichi:confirmEmailChange',
    async (_e, currentPassword: string, newEmail: string, code: string) => {
      if (!config.authApiUrl) {
        throw new Error('Alteração de e-mail indisponível neste ambiente.');
      }
      const active = accountStore.getActiveRecord();
      if (!active || active.mode !== 'offline') {
        throw new Error('Disponível apenas para contas locais conectadas.');
      }
      return cloudConfirmEmailChange(
        config.authApiUrl,
        active.username,
        currentPassword,
        newEmail,
        code
      );
    }
  );
  ipcMain.handle('tenkaichi:toggleTwoFactor', async (_e, currentPassword: string, enabled: boolean) => {
    if (!config.authApiUrl) {
      throw new Error('2FA indisponível neste ambiente.');
    }
    const active = accountStore.getActiveRecord();
    if (!active || active.mode !== 'offline') {
      throw new Error('Disponível apenas para contas locais conectadas.');
    }
    return cloudToggleTwoFactor(config.authApiUrl, active.username, currentPassword, enabled);
  });
  ipcMain.handle(
    'tenkaichi:changePassword',
    async (_e, currentPassword: string, newPassword: string) => {
      if (!config.authApiUrl) {
        throw new Error('Alteração de senha indisponível neste ambiente.');
      }
      const active = accountStore.getActiveRecord();
      if (!active || active.mode !== 'offline') {
        throw new Error('Disponível apenas para contas locais conectadas.');
      }
      const res = await cloudChangePassword(
        config.authApiUrl,
        active.username,
        currentPassword,
        newPassword
      );
      localVault.syncCloudAccount(active.username, newPassword);
      accountStore.addOfflineAccount(active.username, newPassword);
      return res;
    }
  );
  ipcMain.handle(
    'tenkaichi:deleteAccount',
    async (_e, currentPassword: string, confirmUsername: string) => {
      if (!config.authApiUrl) {
        throw new Error('Exclusão de conta indisponível neste ambiente.');
      }
      const active = accountStore.getActiveRecord();
      if (!active || active.mode !== 'offline') {
        throw new Error('Disponível apenas para contas locais conectadas.');
      }
      await cloudDeleteAccount(
        config.authApiUrl,
        active.username,
        currentPassword,
        confirmUsername
      );
      localVault.removeUser(active.username);
      return accountStore.removeAccount(active.id);
    }
  );
  ipcMain.handle(
    'tenkaichi:linkAccountEmail',
    async (_e, username: string, password: string, email: string) => {
      if (!config.authApiUrl) {
        throw new Error('Vinculação de e-mail indisponível neste ambiente.');
      }
      const cloud = await cloudLinkAccountEmail(config.authApiUrl, username, password, email);
      const synced = localVault.syncCloudAccount(cloud.username, password);
      const acc = accountStore.addOfflineAccount(synced.username, password);
      return { ...acc, hasEmail: true };
    }
  );
  ipcMain.handle('tenkaichi:resetLocalPassword', (_e, username: string, newPassword: string) => {
    if (config.authApiUrl) {
      throw new Error('Use o código de verificação por e-mail para redefinir sua senha.');
    }
    const res = localVault.resetPassword(username, newPassword);
    return accountStore.addOfflineAccount(res.username, newPassword);
  });
  ipcMain.handle('tenkaichi:requestPasswordResetCode', async (_e, email: string) => {
    if (!config.authApiUrl) {
      throw new Error('Recuperação por e-mail indisponível neste ambiente.');
    }
    return cloudRequestPasswordResetCode(config.authApiUrl, email);
  });
  ipcMain.handle(
    'tenkaichi:confirmPasswordResetCode',
    async (_e, email: string, code: string, newPassword: string) => {
      if (!config.authApiUrl) {
        throw new Error('Recuperação por e-mail indisponível neste ambiente.');
      }
      const cloud = await cloudConfirmPasswordResetCode(config.authApiUrl, email, code, newPassword);
      const synced = localVault.syncCloudAccount(cloud.username, newPassword);
      return accountStore.addOfflineAccount(synced.username, newPassword);
    }
  );
  ipcMain.handle('tenkaichi:logoutActiveAccount', () => accountStore.logoutActiveAccount());
  ipcMain.handle('tenkaichi:addOfflineAccount', (_e, username: string, serverPassword?: string) =>
    accountStore.addOfflineAccount(username, serverPassword)
  );
  ipcMain.handle('tenkaichi:updateOfflinePassword', (_e, accountId: string, serverPassword: string) => {
    accountStore.updateOfflinePassword(accountId, serverPassword);
  });
  ipcMain.handle('tenkaichi:setActiveAccount', (_e, accountId: string) =>
    accountStore.setActiveAccount(accountId)
  );
  ipcMain.handle('tenkaichi:removeAccount', (_e, accountId: string) =>
    accountStore.removeAccount(accountId)
  );

  const resolveMsaClientId = () => (settingsStore.get().msaClientId || config.msaClientId || '').trim();

  ipcMain.handle('tenkaichi:startMicrosoftLogin', async () => {
    msaAbortController?.abort();
    msaAbortController = new AbortController();
    return startDeviceCodeFlow(resolveMsaClientId());
  });

  ipcMain.handle('tenkaichi:pollMicrosoftLogin', async (_e, deviceCode: string, intervalSec: number) => {
    if (!msaAbortController) msaAbortController = new AbortController();
    const { signal } = msaAbortController;
    const bundle = await pollDeviceCodeToMinecraft(resolveMsaClientId(), deviceCode, intervalSec, signal);
    if (signal.aborted) throw new Error('Login Microsoft cancelado.');
    return accountStore.upsertMicrosoftAccount(bundle);
  });

  ipcMain.handle('tenkaichi:cancelMicrosoftLogin', () => {
    msaAbortController?.abort();
    msaAbortController = null;
  });

  ipcMain.handle('tenkaichi:pingServer', async () => {
    const s = settingsStore.get();
    return pingMinecraftServer(s.serverHost, s.serverPort, 3500, config.minecraftVersion, config.server.maxPlayers);
  });

  ipcMain.handle('tenkaichi:getSettings', () => settingsStore.get());
  ipcMain.handle('tenkaichi:resetSettings', () => settingsStore.reset());
  ipcMain.handle('tenkaichi:saveSettings', (_e, partial: Partial<LauncherSettings>) =>
    settingsStore.update(partial)
  );

  const runLaunchGame = async (savedPassword?: string) => {
    const active = accountStore.getActiveRecord();
    if (!active) {
      throw new Error('Entre ou crie uma conta antes de jogar.');
    }
    const serverPassword = savedPassword !== undefined
      ? savedPassword
      : (active.mode === 'offline' ? accountStore.getDecryptedServerPassword(active.id) : '');
    lastLaunchRequest = { accountId: active.id, serverPassword };
    try {
      // Senha trocada por fora (link do e-mail, outro aparelho): avisa antes de abrir o jogo.
      if (config.authApiUrl && active.mode === 'offline' && serverPassword) {
        try {
          await cloudGetAccountSecurityStatus(config.authApiUrl, active.username, serverPassword);
        } catch (err) {
          if (err instanceof CloudAuthError && err.status === 401) {
            throw new Error('A senha desta conta mudou. Saia da conta e entre de novo com a senha nova.');
          }
        }
      }
      await activePackSync;
      await gameRunner.launch({
        dataDir,
        config,
        settings: settingsStore.get(),
        account: active,
        serverPassword,
        skipPackSync: true,
        onUpdateAccountTokens: (bundle) => accountStore.updateMicrosoftTokens(bundle),
        onProgress: (ev) => {
          mainWindow?.webContents.send('tenkaichi:launchProgress', ev);
          // minimizado, o launcher para de desenhar e deixa GPU e RAM para o jogo
          if (ev.phase === 'running') mainWindow?.minimize();
          // volta quando o jogo fecha, para o jogador ver o motivo de uma queda
          else if ((ev.phase === 'exited' || ev.phase === 'error') && mainWindow?.isMinimized()) mainWindow.restore();
        },
        onLog: (line) => mainWindow?.webContents.send('tenkaichi:gameLog', line),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLauncherLog(dataDir, `launchGame error: ${err instanceof Error ? err.stack || err.message : String(err)}`);
      mainWindow?.webContents.send('tenkaichi:launchProgress', { phase: 'error', message: msg });
      throw err;
    }
  };

  const applyPendingModpackUpdate = async () => {
    if (modpackAutoUpdateInProgress) return;
    const manifestUrl = config.updates?.modpackManifestUrl;
    if (!manifestUrl) return;
    const currentInstanceDir = settingsStore.get().instanceDir;
    const version = pendingModpackVersion || undefined;

    modpackAutoUpdateInProgress = true;
    const wasRunning = gameRunner.isRunning();
    try {
      if (wasRunning) {
        appendLauncherLog(dataDir, `modpack update v${version || '?'}: closing game to update and rejoin`);
        sendUpdateStatus({
          phase: 'downloading',
          version,
          percent: 5,
          message: 'Fechando jogo para atualizar mods...',
        });
        await stopGameAndWait(6000);
      } else {
        appendLauncherLog(dataDir, `modpack update v${version || '?'}: syncing in background`);
        sendUpdateStatus({
          phase: 'downloading',
          version,
          percent: 10,
          message: 'Atualizando mods em segundo plano...',
        });
      }
      await syncRemoteModpack(currentInstanceDir, manifestUrl, (msg, pct) => {
        sendUpdateStatus({
          phase: 'downloading',
          version,
          percent: pct ?? 50,
          message: msg,
        });
      });
      pendingModpackVersion = null;
      if (wasRunning && lastLaunchRequest) {
        sendUpdateStatus({
          phase: 'not-available',
          message: 'Atualizado! Reconectando ao servidor...',
        });
        void runLaunchGame(lastLaunchRequest.serverPassword).catch(() => {});
      } else {
        sendUpdateStatus({
          phase: 'not-available',
          message: 'Mods atualizados em segundo plano!',
        });
      }
    } catch (err) {
      appendLauncherLog(dataDir, `modpack auto-update error: ${err instanceof Error ? err.message : String(err)}`);
      sendUpdateStatus({ phase: 'error', message: 'Falha ao atualizar os mods. Nova tentativa em instantes.' });
    } finally {
      modpackAutoUpdateInProgress = false;
    }
  };

  const checkRemoteModpackAutoUpdate = async () => {
    if (modpackAutoUpdateInProgress) return;
    const launcherVisible = mainWindow !== null && !mainWindow.isDestroyed() && mainWindow.isVisible();
    const runningOwnedGame = gameRunner.isRunning();
    // Strict guard: do NOT check, open, or prompt when launcher is closed/hidden and its own game isn't running
    if (!launcherVisible && !runningOwnedGame) return;

    const manifestUrl = config.updates?.modpackManifestUrl;
    if (!manifestUrl) return;
    const currentInstanceDir = settingsStore.get().instanceDir;
    const pending = await hasPendingModpackUpdate(currentInstanceDir, manifestUrl);
    if (!pending.needsUpdate) {
      pendingModpackVersion = null;
      return;
    }

    pendingModpackVersion = pending.version || 'nova';
    if (runningOwnedGame) {
      // Do NOT force-close the game — show prompt modal instead
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      sendUpdateStatus({
        phase: 'downloaded',
        version: pending.version,
        percent: 100,
        message: 'Nova atualização disponível! A host será reiniciada em breve.',
      });
      return;
    }
    await applyPendingModpackUpdate();
  };

  setTimeout(() => {
    void checkRemoteModpackAutoUpdate();
  }, 15_000);
  setInterval(() => {
    void checkRemoteModpackAutoUpdate();
  }, 3 * 60 * 1000);

  ipcMain.handle('tenkaichi:launchGame', async () => {
    await runLaunchGame();
  });

  ipcMain.handle('tenkaichi:stopGame', () => {
    gameRunner.stop();
  });

  ipcMain.handle('tenkaichi:getAppVersion', () => app.getVersion());
  ipcMain.handle('tenkaichi:checkForUpdates', () => checkForLauncherUpdates(true));
  ipcMain.handle('tenkaichi:installUpdate', async () => {
    if (hasPendingLauncherUpdate()) {
      if (gameRunner.isRunning()) {
        sendUpdateStatus({
          phase: 'downloading',
          percent: 100,
          message: 'Fechando jogo para instalar atualização...',
        });
        await stopGameAndWait(6000);
      }
      quitAndInstallUpdate();
      return;
    }
    if (pendingModpackVersion !== null) {
      await applyPendingModpackUpdate();
    }
  });

  ipcMain.handle('tenkaichi:openExternal', async (_e, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URL
    }
  });

  ipcMain.handle('tenkaichi:copyToClipboard', (_e, text: string) => {
    clipboard.writeText(text);
  });

  ipcMain.handle('tenkaichi:windowControl', (_e, action: 'minimize' | 'maximize' | 'close') => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(dataDir);
  });

  app.on('before-quit', () => {
    gameRunner.detachForLauncherExit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
