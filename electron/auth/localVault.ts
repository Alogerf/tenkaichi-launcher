import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeOfflineUuid, validateMinecraftUsername } from './offline';

export interface SafeStorageProvider {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

export interface VaultUserRecord {
  id: string;
  username: string;
  uuid: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntilMs: number;
  createdAt: number;
  lastLoginAt: number;
}

interface VaultPayload {
  formatVersion: number;
  users: VaultUserRecord[];
}

export interface LocalVaultAuthResult {
  id: string;
  username: string;
  uuid: string;
}

const MIN_PASSWORD_LEN = 6;
const MAX_PASSWORD_LEN = 72;

export function validateVaultPassword(password: string): string | null {
  if (!password) return 'Digite uma senha.';
  if (password.length < MIN_PASSWORD_LEN) {
    return `A senha deve ter no mínimo ${MIN_PASSWORD_LEN} caracteres.`;
  }
  if (password.length > MAX_PASSWORD_LEN) {
    return `A senha deve ter no máximo ${MAX_PASSWORD_LEN} caracteres.`;
  }
  return null;
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:16384:8:1:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  const actual = crypto.scryptSync(password, salt, 64, { N, r, p });
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Encrypted local credential vault bound to the PC owner:
 * - Uses Electron safeStorage (DPAPI on Windows, Secret Service/KWallet on Linux) when available.
 * - Falls back to AES-256-GCM using a 0600 local key combined with scrypt(owner+homedir+hostname).
 * - Stores passwords only as salted scrypt hashes.
 */
export class LocalVault {
  private readonly vaultPath: string;
  private readonly keyPath: string;
  private readonly safeStorage?: SafeStorageProvider;
  private users: VaultUserRecord[] = [];

  static readonly MAX_FAILED_ATTEMPTS = 5;
  static readonly LOCKOUT_MS = 5 * 60 * 1000;

  constructor(dataDir: string, safeStorage?: SafeStorageProvider) {
    this.vaultPath = path.join(dataDir, 'tenkaichi.vault.enc');
    this.keyPath = path.join(dataDir, '.vault.owner.key');
    this.safeStorage = safeStorage;
    this.load();
  }

  private deriveOwnerKey(): Buffer {
    fs.mkdirSync(path.dirname(this.keyPath), { recursive: true });
    let randomPart: string;
    if (fs.existsSync(this.keyPath)) {
      randomPart = fs.readFileSync(this.keyPath, 'utf8').trim();
    } else {
      randomPart = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(this.keyPath, randomPart, { encoding: 'utf8', mode: 0o600 });
    }
    const ownerInfo = `${os.userInfo().username}:${os.homedir()}:${os.hostname()}`;
    return crypto.scryptSync(randomPart, `tenkaichi-vault:${ownerInfo}`, 32, { N: 16384, r: 8, p: 1 });
  }

  private encryptPayload(jsonText: string): string {
    try {
      if (this.safeStorage?.isEncryptionAvailable()) {
        const cipherBuf = this.safeStorage.encryptString(jsonText);
        return JSON.stringify({ v: 1, mode: 'os', data: cipherBuf.toString('base64') });
      }
    } catch {
      // fall through to owner-bound AES-256-GCM
    }
    const key = this.deriveOwnerKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(jsonText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      v: 1,
      mode: 'aes',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: enc.toString('base64'),
    });
  }

  private decryptPayload(rawFile: string): string | null {
    try {
      const envelope = JSON.parse(rawFile) as {
        mode?: string;
        iv?: string;
        tag?: string;
        data?: string;
      };
      if (envelope.mode === 'os' && envelope.data && this.safeStorage?.isEncryptionAvailable()) {
        return this.safeStorage.decryptString(Buffer.from(envelope.data, 'base64'));
      }
      if (envelope.mode === 'aes' && envelope.iv && envelope.tag && envelope.data) {
        const key = this.deriveOwnerKey();
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
        decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
        const dec = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]);
        return dec.toString('utf8');
      }
      return null;
    } catch {
      return null;
    }
  }

  private load(): void {
    if (!fs.existsSync(this.vaultPath)) {
      this.users = [];
      return;
    }
    try {
      const raw = fs.readFileSync(this.vaultPath, 'utf8');
      const jsonText = this.decryptPayload(raw);
      if (!jsonText) {
        this.users = [];
        return;
      }
      const parsed = JSON.parse(jsonText) as VaultPayload;
      this.users = Array.isArray(parsed.users) ? parsed.users : [];
    } catch {
      this.users = [];
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true });
    const jsonText = JSON.stringify({ formatVersion: 1, users: this.users } satisfies VaultPayload);
    const encrypted = this.encryptPayload(jsonText);
    const tmp = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmp, encrypted, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.vaultPath);
  }

  register(usernameInput: string, password: string, nowMs = Date.now()): LocalVaultAuthResult {
    const nickErr = validateMinecraftUsername(usernameInput);
    if (nickErr) throw new Error(nickErr);
    const pwdErr = validateVaultPassword(password);
    if (pwdErr) throw new Error(pwdErr);

    const username = usernameInput.trim();
    if (this.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      throw new Error('Este nick já está cadastrado. Faça login ou recupere a senha.');
    }

    const rec: VaultUserRecord = {
      id: crypto.randomUUID(),
      username,
      uuid: computeOfflineUuid(username),
      passwordHash: hashPasswordScrypt(password),
      failedAttempts: 0,
      lockedUntilMs: 0,
      createdAt: nowMs,
      lastLoginAt: nowMs,
    };
    this.users.push(rec);
    this.save();
    return { id: rec.id, username: rec.username, uuid: rec.uuid };
  }

  login(usernameInput: string, password: string, nowMs = Date.now()): LocalVaultAuthResult {
    const clean = usernameInput.trim();
    if (!clean || !password) {
      throw new Error('Digite seu nick e senha.');
    }
    const rec = this.users.find((u) => u.username.toLowerCase() === clean.toLowerCase());
    if (!rec) {
      throw new Error('Conta não encontrada.');
    }
    if (rec.lockedUntilMs > nowMs) {
      const waitMin = Math.ceil((rec.lockedUntilMs - nowMs) / 60000);
      throw new Error(`Conta bloqueada temporariamente por tentativas erradas. Aguarde ${waitMin} min ou redefina a senha.`);
    }

    if (!verifyPasswordScrypt(password, rec.passwordHash)) {
      rec.failedAttempts += 1;
      if (rec.failedAttempts >= LocalVault.MAX_FAILED_ATTEMPTS) {
        rec.lockedUntilMs = nowMs + LocalVault.LOCKOUT_MS;
        rec.failedAttempts = 0;
        this.save();
        throw new Error('Muitas senhas incorretas. Conta bloqueada por 5 minutos.');
      }
      this.save();
      throw new Error('Senha incorreta.');
    }

    rec.failedAttempts = 0;
    rec.lockedUntilMs = 0;
    rec.lastLoginAt = nowMs;
    this.save();
    return { id: rec.id, username: rec.username, uuid: rec.uuid };
  }

  resetPassword(usernameInput: string, newPassword: string, nowMs = Date.now()): LocalVaultAuthResult {
    const clean = usernameInput.trim();
    if (!clean) throw new Error('Digite o nick da conta.');
    const pwdErr = validateVaultPassword(newPassword);
    if (pwdErr) throw new Error(pwdErr);

    const rec = this.users.find((u) => u.username.toLowerCase() === clean.toLowerCase());
    if (!rec) {
      throw new Error('Conta não encontrada neste PC. Crie a conta primeiro.');
    }

    rec.passwordHash = hashPasswordScrypt(newPassword);
    rec.failedAttempts = 0;
    rec.lockedUntilMs = 0;
    rec.lastLoginAt = nowMs;
    this.save();
    return { id: rec.id, username: rec.username, uuid: rec.uuid };
  }

  syncCloudAccount(usernameInput: string, password: string, nowMs = Date.now()): LocalVaultAuthResult {
    const username = usernameInput.trim();
    const existing = this.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (existing) {
      existing.passwordHash = hashPasswordScrypt(password);
      existing.failedAttempts = 0;
      existing.lockedUntilMs = 0;
      existing.lastLoginAt = nowMs;
      this.save();
      return { id: existing.id, username: existing.username, uuid: existing.uuid };
    }
    return this.register(username, password, nowMs);
  }

  removeUser(usernameInput: string): void {
    const target = usernameInput.trim().toLowerCase();
    const before = this.users.length;
    this.users = this.users.filter((u) => u.username.toLowerCase() !== target);
    if (this.users.length !== before) {
      this.save();
    }
  }
}
