export type AccountMode = 'msa' | 'offline';

export interface LauncherAccount {
  id: string;
  mode: AccountMode;
  username: string;
  uuid: string;
  active: boolean;
  skinUrl?: string;
  hasServerPassword?: boolean;
  hasEmail?: boolean;
  twoFactorEnabled?: boolean;
  ownsMinecraft?: boolean;
  createdAt: number;
  lastUsedAt: number;
}

export interface AccountSecurityStatus {
  hasEmail: boolean;
  maskedEmail: string | null;
  twoFactorEnabled: boolean;
}

export interface LoginChallengeResponse extends LauncherAccount {
  requires2fa?: boolean;
  challengeId?: string;
  maskedEmail?: string;
}

export interface StoredAccountRecord extends LauncherAccount {
  msaAccessToken?: string;
  msaRefreshToken?: string;
  msaExpiresAt?: number;
  mcAccessToken?: string;
  mcExpiresAt?: number;
  encryptedServerPassword?: string;
}

export interface DeviceCodePrompt {
  userCode: string;
  verificationUri: string;
  deviceCode: string;
  expiresIn: number;
  interval: number;
  message: string;
}

export interface ServerStatus {
  online: boolean;
  host: string;
  port: number;
  playersOnline: number;
  playersMax: number;
  version: string;
  latencyMs: number;
  motd?: string;
  checkedAt: number;
}

export interface LauncherSettings {
  memoryMb: number;
  javaPath: string;
  instanceDir: string;
  jvmArgs: string;
  serverHost: string;
  serverPort: number;
  autoConnectServer: boolean;
  windowWidth: number;
  windowHeight: number;
  bridgeSecret: string;
  msaClientId?: string;
}

export interface LaunchProgressEvent {
  phase: 'idle' | 'checking_java' | 'downloading_java' | 'resolving_meta' | 'downloading_files' | 'launching' | 'running' | 'exited' | 'error';
  message: string;
  current?: number;
  total?: number;
  percent?: number;
}

export interface UpdateStatusEvent {
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface TenkaichiConfig {
  appName: string;
  subtitle: string;
  minecraftVersion: string;
  forgeVersion: string;
  lwjglVersion: string;
  server: {
    name: string;
    host: string;
    port: number;
    maxPlayers: number;
  };
  msaClientId: string;
  authApiUrl?: string;
  updates?: {
    githubOwner: string;
    githubRepo: string;
    modpackManifestUrl: string;
  };
  bridgeSecret: string;
  links: {
    store: string;
    portalUrl?: string;
    checkoutApiUrl?: string;
    discord: string;
    wiki: string;
    support: string;
  };
}

export interface TenkaichiAPI {
  getConfig: () => Promise<TenkaichiConfig>;
  getPlatform: () => Promise<{ platform: string; arch: string; dataDir: string }>;
  // Local Vault & Microsoft Accounts
  listAccounts: () => Promise<LauncherAccount[]>;
  registerLocalAccount: (username: string, password: string, email?: string) => Promise<LauncherAccount>;
  loginLocalAccount: (username: string, password: string) => Promise<LoginChallengeResponse>;
  verifyTwoFactorLogin: (
    challengeId: string,
    username: string,
    password: string,
    code: string
  ) => Promise<LauncherAccount>;
  linkAccountEmail: (username: string, password: string, email: string) => Promise<LauncherAccount>;
  getAccountSecurityStatus: () => Promise<AccountSecurityStatus>;
  requestEmailChange: (currentPassword: string, newEmail: string) => Promise<{ ok: boolean; maskedEmail: string }>;
  confirmEmailChange: (currentPassword: string, newEmail: string, code: string) => Promise<{ ok: boolean; maskedEmail: string }>;
  toggleTwoFactor: (currentPassword: string, enabled: boolean) => Promise<{ ok: boolean; twoFactorEnabled: boolean }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean }>;
  deleteAccount: (currentPassword: string, confirmUsername: string) => Promise<LauncherAccount[]>;
  resetLocalPassword: (username: string, newPassword: string) => Promise<LauncherAccount>;
  requestPasswordResetCode: (email: string) => Promise<{ ok: boolean; message: string }>;
  confirmPasswordResetCode: (email: string, code: string, newPassword: string) => Promise<LauncherAccount>;
  logoutActiveAccount: () => Promise<LauncherAccount[]>;
  addOfflineAccount: (username: string, serverPassword?: string) => Promise<LauncherAccount>;
  updateOfflinePassword: (accountId: string, serverPassword: string) => Promise<void>;
  setActiveAccount: (accountId: string) => Promise<LauncherAccount[]>;
  removeAccount: (accountId: string) => Promise<LauncherAccount[]>;
  startMicrosoftLogin: () => Promise<DeviceCodePrompt>;
  pollMicrosoftLogin: (deviceCode: string, intervalSec: number) => Promise<LauncherAccount>;
  cancelMicrosoftLogin: () => Promise<void>;
  // Server status
  pingServer: () => Promise<ServerStatus>;
  // Settings
  getSettings: () => Promise<LauncherSettings>;
  resetSettings: () => Promise<LauncherSettings>;
  saveSettings: (partial: Partial<LauncherSettings>) => Promise<LauncherSettings>;
  // Launch
  launchGame: () => Promise<void>;
  stopGame: () => Promise<void>;
  onLaunchProgress: (cb: (ev: LaunchProgressEvent) => void) => () => void;
  onGameLog: (cb: (line: string) => void) => () => void;
  // Updates
  getAppVersion: () => Promise<string>;
  checkForUpdates: () => Promise<{ started: boolean; message?: string }>;
  installUpdate: () => Promise<void>;
  onUpdateStatus: (cb: (ev: UpdateStatusEvent) => void) => () => void;
  // Window & external
  openExternal: (url: string) => Promise<void>;
  copyToClipboard: (text: string) => Promise<void>;
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
}
