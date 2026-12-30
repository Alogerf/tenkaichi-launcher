import { contextBridge, ipcRenderer } from 'electron';
import type { LaunchProgressEvent, LauncherSettings, TenkaichiAPI, UpdateStatusEvent } from '../shared/types';

const api: TenkaichiAPI = {
  getConfig: () => ipcRenderer.invoke('tenkaichi:getConfig'),
  getPlatform: () => ipcRenderer.invoke('tenkaichi:getPlatform'),

  listAccounts: () => ipcRenderer.invoke('tenkaichi:listAccounts'),
  registerLocalAccount: (username, password, email) =>
    ipcRenderer.invoke('tenkaichi:registerLocalAccount', username, password, email),
  loginLocalAccount: (username, password) =>
    ipcRenderer.invoke('tenkaichi:loginLocalAccount', username, password),
  verifyTwoFactorLogin: (challengeId, username, password, code) =>
    ipcRenderer.invoke('tenkaichi:verifyTwoFactorLogin', challengeId, username, password, code),
  linkAccountEmail: (username, password, email) =>
    ipcRenderer.invoke('tenkaichi:linkAccountEmail', username, password, email),
  getAccountSecurityStatus: () => ipcRenderer.invoke('tenkaichi:getAccountSecurityStatus'),
  requestEmailChange: (currentPassword, newEmail) =>
    ipcRenderer.invoke('tenkaichi:requestEmailChange', currentPassword, newEmail),
  confirmEmailChange: (currentPassword, newEmail, code) =>
    ipcRenderer.invoke('tenkaichi:confirmEmailChange', currentPassword, newEmail, code),
  toggleTwoFactor: (currentPassword, enabled) =>
    ipcRenderer.invoke('tenkaichi:toggleTwoFactor', currentPassword, enabled),
  changePassword: (currentPassword, newPassword) =>
    ipcRenderer.invoke('tenkaichi:changePassword', currentPassword, newPassword),
  deleteAccount: (currentPassword, confirmUsername) =>
    ipcRenderer.invoke('tenkaichi:deleteAccount', currentPassword, confirmUsername),
  resetLocalPassword: (username, newPassword) =>
    ipcRenderer.invoke('tenkaichi:resetLocalPassword', username, newPassword),
  requestPasswordResetCode: (email) =>
    ipcRenderer.invoke('tenkaichi:requestPasswordResetCode', email),
  confirmPasswordResetCode: (email, code, newPassword) =>
    ipcRenderer.invoke('tenkaichi:confirmPasswordResetCode', email, code, newPassword),
  logoutActiveAccount: () => ipcRenderer.invoke('tenkaichi:logoutActiveAccount'),
  addOfflineAccount: (username, serverPassword) =>
    ipcRenderer.invoke('tenkaichi:addOfflineAccount', username, serverPassword),
  updateOfflinePassword: (accountId, serverPassword) =>
    ipcRenderer.invoke('tenkaichi:updateOfflinePassword', accountId, serverPassword),
  setActiveAccount: (accountId) => ipcRenderer.invoke('tenkaichi:setActiveAccount', accountId),
  removeAccount: (accountId) => ipcRenderer.invoke('tenkaichi:removeAccount', accountId),
  startMicrosoftLogin: () => ipcRenderer.invoke('tenkaichi:startMicrosoftLogin'),
  pollMicrosoftLogin: (deviceCode, intervalSec) =>
    ipcRenderer.invoke('tenkaichi:pollMicrosoftLogin', deviceCode, intervalSec),
  cancelMicrosoftLogin: () => ipcRenderer.invoke('tenkaichi:cancelMicrosoftLogin'),

  pingServer: () => ipcRenderer.invoke('tenkaichi:pingServer'),

  getSettings: () => ipcRenderer.invoke('tenkaichi:getSettings'),
  resetSettings: () => ipcRenderer.invoke('tenkaichi:resetSettings'),
  saveSettings: (partial: Partial<LauncherSettings>) =>
    ipcRenderer.invoke('tenkaichi:saveSettings', partial),

  launchGame: () => ipcRenderer.invoke('tenkaichi:launchGame'),
  stopGame: () => ipcRenderer.invoke('tenkaichi:stopGame'),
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

  getAppVersion: () => ipcRenderer.invoke('tenkaichi:getAppVersion'),
  checkForUpdates: () => ipcRenderer.invoke('tenkaichi:checkForUpdates'),
  installUpdate: () => ipcRenderer.invoke('tenkaichi:installUpdate'),
  onUpdateStatus: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: UpdateStatusEvent) => cb(ev);
    ipcRenderer.on('tenkaichi:updateStatus', listener);
    return () => ipcRenderer.removeListener('tenkaichi:updateStatus', listener);
  },

  openExternal: (url) => ipcRenderer.invoke('tenkaichi:openExternal', url),
  copyToClipboard: (text) => ipcRenderer.invoke('tenkaichi:copyToClipboard', text),
  windowControl: (action) => ipcRenderer.invoke('tenkaichi:windowControl', action),
};

contextBridge.exposeInMainWorld('tenkaichi', api);
