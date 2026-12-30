import type {
  DeviceCodePrompt,
  LaunchProgressEvent,
  LauncherAccount,
  LauncherSettings,
  ServerStatus,
  TenkaichiAPI,
  TenkaichiConfig,
} from '../../shared/types';

const DEFAULT_CONFIG: TenkaichiConfig = {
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

const STORAGE_ACCOUNTS_KEY = 'tenkaichi_preview_accounts';
const STORAGE_SETTINGS_KEY = 'tenkaichi_preview_settings';

function readPreviewAccounts(): LauncherAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_ACCOUNTS_KEY);
    if (raw) return JSON.parse(raw) as LauncherAccount[];
  } catch {
    // ignore
  }
  return [];
}

function savePreviewAccounts(accs: LauncherAccount[]): void {
  localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(accs));
}

function readPreviewSettings(): LauncherSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) return JSON.parse(raw) as LauncherSettings;
  } catch {
    // ignore
  }
  return {
    memoryMb: 4096,
    javaPath: '',
    instanceDir: '~/.local/share/TenkaichiLauncher/instances/tenkaichi',
    jvmArgs: '',
    serverHost: DEFAULT_CONFIG.server.host,
    serverPort: DEFAULT_CONFIG.server.port,
    autoConnectServer: false,
    windowWidth: 1280,
    windowHeight: 720,
    bridgeSecret: DEFAULT_CONFIG.bridgeSecret,
    msaClientId: 'e7466207-be8c-4bee-b197-f640a5b91858',
  };
}

let progressListeners: Array<(ev: LaunchProgressEvent) => void> = [];
let logListeners: Array<(line: string) => void> = [];

export const webFallbackApi: TenkaichiAPI = {
  getConfig: async () => DEFAULT_CONFIG,
  getPlatform: async () => ({ platform: 'linux', arch: 'x64', dataDir: '~/.local/share/TenkaichiLauncher' }),

  listAccounts: async () => readPreviewAccounts(),
  registerLocalAccount: async (username, password) => {
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${username.toLowerCase()}`,
      mode: 'offline',
      username: username.trim(),
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(password),
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  loginLocalAccount: async (username, password) => {
    const nick = username.trim();
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${nick.toLowerCase()}`,
      mode: 'offline',
      username: nick,
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(password),
      hasEmail: true,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  linkAccountEmail: async (username, password, _email) => {
    const nick = username.trim();
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${nick.toLowerCase()}`,
      mode: 'offline',
      username: nick,
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(password),
      hasEmail: true,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  verifyTwoFactorLogin: async (_challengeId, username, password) => {
    const nick = username.trim();
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${nick.toLowerCase()}`,
      mode: 'offline',
      username: nick,
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(password),
      hasEmail: true,
      twoFactorEnabled: true,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  getAccountSecurityStatus: async () => ({
    hasEmail: true,
    maskedEmail: 'vo***@gmail.com',
    twoFactorEnabled: false,
  }),
  requestEmailChange: async (_pwd, newEmail) => ({ ok: true, maskedEmail: newEmail }),
  confirmEmailChange: async (_pwd, newEmail) => ({ ok: true, maskedEmail: newEmail }),
  toggleTwoFactor: async (_pwd, enabled) => ({ ok: true, twoFactorEnabled: enabled }),
  changePassword: async () => ({ ok: true }),
  deleteAccount: async () => {
    const active = readPreviewAccounts().find((a) => a.active);
    const next = active ? readPreviewAccounts().filter((a) => a.id !== active.id) : [];
    savePreviewAccounts(next);
    return next;
  },
  resetLocalPassword: async (username, password) => {
    const nick = username.trim();
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${nick.toLowerCase()}`,
      mode: 'offline',
      username: nick,
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(password),
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  requestPasswordResetCode: async () => ({
    ok: true,
    message: 'Se o e-mail estiver cadastrado, enviamos um código de 6 dígitos.',
  }),
  confirmPasswordResetCode: async (email, _code, password) => {
    const nick = email.split('@')[0] || 'Player';
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${nick.toLowerCase()}`,
      mode: 'offline',
      username: nick,
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(password),
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  logoutActiveAccount: async () => {
    const next = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    savePreviewAccounts(next);
    return next;
  },
  addOfflineAccount: async (username, serverPassword) => {
    const accs = readPreviewAccounts().map((a) => ({ ...a, active: false }));
    const created: LauncherAccount = {
      id: `offline:${username.toLowerCase()}`,
      mode: 'offline',
      username: username.trim(),
      uuid: '00000000-0000-3000-8000-000000000002',
      active: true,
      hasServerPassword: Boolean(serverPassword),
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    };
    savePreviewAccounts([...accs.filter((a) => a.id !== created.id), created]);
    return created;
  },
  updateOfflinePassword: async () => {},
  setActiveAccount: async (accountId) => {
    const next = readPreviewAccounts().map((a) => ({ ...a, active: a.id === accountId }));
    savePreviewAccounts(next);
    return next;
  },
  removeAccount: async (accountId) => {
    const next = readPreviewAccounts().filter((a) => a.id !== accountId);
    if (next.length > 0 && !next.some((a) => a.active)) next[0].active = true;
    savePreviewAccounts(next);
    return next;
  },
  startMicrosoftLogin: async (): Promise<DeviceCodePrompt> => {
    throw new Error('Configure o Client ID do App Azure "Tenkaichi Launcher" em Configurações para autenticar na Microsoft.');
  },
  pollMicrosoftLogin: async () => {
    throw new Error('Autenticação Microsoft disponível no app desktop.');
  },
  cancelMicrosoftLogin: async () => {},

  pingServer: async (): Promise<ServerStatus> => ({
    online: true,
    host: DEFAULT_CONFIG.server.host,
    port: DEFAULT_CONFIG.server.port,
    playersOnline: 1,
    playersMax: 1000,
    version: '1.20.1',
    latencyMs: 24,
    checkedAt: Date.now(),
  }),

  getSettings: async () => readPreviewSettings(),
  resetSettings: async () => {
    localStorage.removeItem(STORAGE_SETTINGS_KEY);
    return readPreviewSettings();
  },
  saveSettings: async (partial) => {
    const merged = { ...readPreviewSettings(), ...partial };
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  },

  launchGame: async () => {
    progressListeners.forEach((cb) => cb({ phase: 'launching', message: 'Preview web.', percent: 100 }));
    setTimeout(() => {
      progressListeners.forEach((cb) => cb({ phase: 'idle', message: 'Pronto para jogar' }));
    }, 1500);
  },
  stopGame: async () => {},
  onLaunchProgress: (cb) => {
    progressListeners.push(cb);
    return () => {
      progressListeners = progressListeners.filter((f) => f !== cb);
    };
  },
  onGameLog: (cb) => {
    logListeners.push(cb);
    return () => {
      logListeners = logListeners.filter((f) => f !== cb);
    };
  },

  getAppVersion: async () => '1.0.0',
  checkForUpdates: async () => ({ started: false, message: 'Auto-update disponível no app desktop.' }),
  installUpdate: async () => {},
  onUpdateStatus: () => () => {},

  openExternal: async (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  },
  copyToClipboard: async (text) => {
    await navigator.clipboard?.writeText(text);
  },
  windowControl: async () => {},
};

export function getTenkaichiApi(): TenkaichiAPI {
  return window.tenkaichi ?? webFallbackApi;
}
