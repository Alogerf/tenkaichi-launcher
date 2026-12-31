import { contextBridge, ipcRenderer } from 'electron';
import type { LaunchProgressEvent, LauncherSettings, TenkaichiAPI, UpdateStatusEvent } from '../shared/types';

/** Tira o prefixo técnico do Electron: o jogador vê só o motivo. */
async function invoke(channel: string, ...args: unknown[]) {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(msg.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''));
  }
}

const api: TenkaichiAPI = {
  getConfig: () => invoke('tenkaichi:getConfig'),
  getPlatform: () => invoke('tenkaichi:getPlatform'),

  listAccounts: () => invoke('tenkaichi:listAccounts'),
  registerLocalAccount: (username, password, email) =>
    invoke('tenkaichi:registerLocalAccount', username, password, email),
  loginLocalAccount: (username, password) =>
    invoke('tenkaichi:loginLocalAccount', username, password),
  verifyTwoFactorLogin: (challengeId, username, password, code) =>
    invoke('tenkaichi:verifyTwoFactorLogin', challengeId, username, password, code),
  linkAccountEmail: (username, password, email) =>
    invoke('tenkaichi:linkAccountEmail', username, password, email),
  getAccountSecurityStatus: () => invoke('tenkaichi:getAccountSecurityStatus'),
  requestEmailChange: (currentPassword, newEmail) =>
    invoke('tenkaichi:requestEmailChange', currentPassword, newEmail),
  confirmEmailChange: (currentPassword, newEmail, code) =>
    invoke('tenkaichi:confirmEmailChange', currentPassword, newEmail, code),
  toggleTwoFactor: (currentPassword, enabled) =>
    invoke('tenkaichi:toggleTwoFactor', currentPassword, enabled),
  changePassword: (currentPassword, newPassword) =>
    invoke('tenkaichi:changePassword', currentPassword, newPassword),
  deleteAccount: (currentPassword, confirmUsername) =>
    invoke('tenkaichi:deleteAccount', currentPassword, confirmUsername),
  resetLocalPassword: (username, newPassword) =>
    invoke('tenkaichi:resetLocalPassword', username, newPassword),
  requestPasswordResetCode: (email) =>
    invoke('tenkaichi:requestPasswordResetCode', email),
  confirmPasswordResetCode: (email, code, newPassword) =>
    invoke('tenkaichi:confirmPasswordResetCode', email, code, newPassword),
  logoutActiveAccount: () => invoke('tenkaichi:logoutActiveAccount'),
  addOfflineAccount: (username, serverPassword) =>
    invoke('tenkaichi:addOfflineAccount', username, serverPassword),
  updateOfflinePassword: (accountId, serverPassword) =>
    invoke('tenkaichi:updateOfflinePassword', accountId, serverPassword),
  setActiveAccount: (accountId) => invoke('tenkaichi:setActiveAccount', accountId),
  removeAccount: (accountId) => invoke('tenkaichi:removeAccount', accountId),
  startMicrosoftLogin: () => invoke('tenkaichi:startMicrosoftLogin'),
  pollMicrosoftLogin: (deviceCode, intervalSec) =>
    invoke('tenkaichi:pollMicrosoftLogin', deviceCode, intervalSec),
  cancelMicrosoftLogin: () => invoke('tenkaichi:cancelMicrosoftLogin'),

  pingServer: () => invoke('tenkaichi:pingServer'),

  getSettings: () => invoke('tenkaichi:getSettings'),
  resetSettings: () => invoke('tenkaichi:resetSettings'),
  saveSettings: (partial: Partial<LauncherSettings>) =>
    invoke('tenkaichi:saveSettings', partial),

  launchGame: () => invoke('tenkaichi:launchGame'),
  stopGame: () => invoke('tenkaichi:stopGame'),
  onLaunchProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: LaunchProgressEvent) => cb(ev);
    ipcRenderer.on('tenkaichi:launchProgress', listener);
    return () => ipcRenderer.removeListener('tenkaichi:launchProgress', listener);
  },
  onGameLog: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, line: string) => cb(line);
    ipcRenderer.on('tenkaichi:gameLog', listener);
    return () => ipcRenderer.removeListener('tenkaichi:gameLog', listener);
  },

  getAppVersion: () => invoke('tenkaichi:getAppVersion'),
  checkForUpdates: () => invoke('tenkaichi:checkForUpdates'),
  installUpdate: () => invoke('tenkaichi:installUpdate'),
  onUpdateStatus: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: UpdateStatusEvent) => cb(ev);
    ipcRenderer.on('tenkaichi:updateStatus', listener);
    return () => ipcRenderer.removeListener('tenkaichi:updateStatus', listener);
  },

  openExternal: (url) => invoke('tenkaichi:openExternal', url),
  copyToClipboard: (text) => invoke('tenkaichi:copyToClipboard', text),
  windowControl: (action) => invoke('tenkaichi:windowControl', action),
};

contextBridge.exposeInMainWorld('tenkaichi', api);
