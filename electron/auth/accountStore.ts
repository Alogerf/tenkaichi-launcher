import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LauncherAccount, StoredAccountRecord } from '../../shared/types';
import { computeOfflineUuid, validateMinecraftUsername } from './offline';
import type { MicrosoftAuthBundle } from './microsoft';

interface SafeStorageLike {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

interface AccountsFile {
  formatVersion: number;
  accounts: StoredAccountRecord[];
}

export class AccountStore {
  private readonly filePath: string;
  private readonly fallbackKeyPath: string;
  private readonly safeStorage?: SafeStorageLike;
  private records: StoredAccountRecord[] = [];

  constructor(dataDir: string, safeStorage?: SafeStorageLike) {
    this.filePath = path.join(dataDir, 'accounts.json');
    this.fallbackKeyPath = path.join(dataDir, '.local.key');
    this.safeStorage = safeStorage;
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) {
      this.records = [];
      return;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as AccountsFile;
      this.records = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    } catch {
      this.records = [];
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload: AccountsFile = { formatVersion: 1, accounts: this.records };
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private getOrCreateFallbackKey(): Buffer {
    if (fs.existsSync(this.fallbackKeyPath)) {
      const hex = fs.readFileSync(this.fallbackKeyPath, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    fs.mkdirSync(path.dirname(this.fallbackKeyPath), { recursive: true });
    const key = crypto.randomBytes(32);
    fs.writeFileSync(this.fallbackKeyPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    return key;
  }

  private encryptSecret(plain: string): string {
    if (!plain) return '';
    try {
      if (this.safeStorage?.isEncryptionAvailable()) {
        return `safe:${this.safeStorage.encryptString(plain).toString('base64')}`;
      }
    } catch {
      // fallback below
    }
    const key = this.getOrCreateFallbackKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `aes:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  }

  private decryptSecret(stored?: string): string {
    if (!stored) return '';
    if (stored.startsWith('safe:')) {
      try {
        if (this.safeStorage?.isEncryptionAvailable()) {
          return this.safeStorage.decryptString(Buffer.from(stored.slice(5), 'base64'));
        }
      } catch {
        return '';
      }
      return '';
    }
    if (stored.startsWith('aes:')) {
      try {
        const [, ivB64, tagB64, encB64] = stored.split(':');
        const key = this.getOrCreateFallbackKey();
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
        decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
        const dec = Buffer.concat([decipher.update(Buffer.from(encB64, 'base64')), decipher.final()]);
        return dec.toString('utf8');
      } catch {
        return '';
      }
    }
    return '';
  }

  private toPublic(rec: StoredAccountRecord): LauncherAccount {
    return {
      id: rec.id,
      mode: rec.mode,
      username: rec.username,
      uuid: rec.uuid,
      active: rec.active,
      skinUrl: rec.skinUrl,
      hasServerPassword: Boolean(rec.encryptedServerPassword),
      ownsMinecraft: rec.ownsMinecraft,
      createdAt: rec.createdAt,
      lastUsedAt: rec.lastUsedAt,
    };
  }

  listAccounts(): LauncherAccount[] {
    return this.records.map((r) => this.toPublic(r));
  }

  getActiveRecord(): StoredAccountRecord | undefined {
    return this.records.find((r) => r.active);
  }

  logoutActiveAccount(): LauncherAccount[] {
    for (const r of this.records) {
      r.active = false;
    }
    this.save();
    return this.listAccounts();
  }

  getDecryptedServerPassword(accountId: string): string {
    const rec = this.records.find((r) => r.id === accountId);
    return rec ? this.decryptSecret(rec.encryptedServerPassword) : '';
  }

  addOfflineAccount(usernameInput: string, serverPassword?: string): LauncherAccount {
    const err = validateMinecraftUsername(usernameInput);
    if (err) {
      throw new Error(err);
    }
    const username = usernameInput.trim();
    const uuid = computeOfflineUuid(username);
    const id = `offline:${uuid}`;
    const now = Date.now();

    for (const r of this.records) r.active = false;

    const existing = this.records.find((r) => r.id === id);
    if (existing) {
      existing.username = username;
      existing.active = true;
      existing.lastUsedAt = now;
      if (serverPassword !== undefined && serverPassword.length > 0) {
        existing.encryptedServerPassword = this.encryptSecret(serverPassword);
        existing.hasServerPassword = true;
      }
      this.save();
      return this.toPublic(existing);
    }

    const encrypted = serverPassword ? this.encryptSecret(serverPassword) : undefined;
    const created: StoredAccountRecord = {
      id,
      mode: 'offline',
      username,
      uuid,
      active: true,
      hasServerPassword: Boolean(encrypted),
      encryptedServerPassword: encrypted,
      createdAt: now,
      lastUsedAt: now,
    };
    this.records.push(created);
    this.save();
    return this.toPublic(created);
  }

  updateOfflinePassword(accountId: string, serverPassword: string): void {
    const rec = this.records.find((r) => r.id === accountId && r.mode === 'offline');
    if (!rec) throw new Error('Conta pirata não encontrada.');
    rec.encryptedServerPassword = serverPassword ? this.encryptSecret(serverPassword) : undefined;
    rec.hasServerPassword = Boolean(rec.encryptedServerPassword);
    this.save();
  }

  upsertMicrosoftAccount(bundle: MicrosoftAuthBundle): LauncherAccount {
    const id = `msa:${bundle.uuid}`;
    const now = Date.now();
    for (const r of this.records) r.active = false;

    const existing = this.records.find((r) => r.id === id);
    if (existing) {
      existing.username = bundle.username;
      existing.uuid = bundle.uuid;
      existing.skinUrl = bundle.skinUrl;
      existing.ownsMinecraft = bundle.ownsMinecraft;
      existing.msaAccessToken = bundle.msaAccessToken;
      existing.msaRefreshToken = bundle.msaRefreshToken;
      existing.msaExpiresAt = bundle.msaExpiresAt;
      existing.mcAccessToken = bundle.mcAccessToken;
      existing.mcExpiresAt = bundle.mcExpiresAt;
      existing.active = true;
      existing.lastUsedAt = now;
      this.save();
      return this.toPublic(existing);
    }

    const created: StoredAccountRecord = {
      id,
      mode: 'msa',
      username: bundle.username,
      uuid: bundle.uuid,
      active: true,
      skinUrl: bundle.skinUrl,
      ownsMinecraft: bundle.ownsMinecraft,
      msaAccessToken: bundle.msaAccessToken,
      msaRefreshToken: bundle.msaRefreshToken,
      msaExpiresAt: bundle.msaExpiresAt,
      mcAccessToken: bundle.mcAccessToken,
      mcExpiresAt: bundle.mcExpiresAt,
      createdAt: now,
      lastUsedAt: now,
    };
    this.records.push(created);
    this.save();
    return this.toPublic(created);
  }

  setActiveAccount(accountId: string): LauncherAccount[] {
    const target = this.records.find((r) => r.id === accountId);
    if (!target) {
      throw new Error('Conta não encontrada.');
    }
    for (const r of this.records) {
      r.active = r.id === accountId;
    }
    target.lastUsedAt = Date.now();
    this.save();
    return this.listAccounts();
  }

  removeAccount(accountId: string): LauncherAccount[] {
    this.records = this.records.filter((r) => r.id !== accountId);
    if (this.records.length > 0 && !this.records.some((r) => r.active)) {
      this.records[0].active = true;
    }
    this.save();
    return this.listAccounts();
  }
}
