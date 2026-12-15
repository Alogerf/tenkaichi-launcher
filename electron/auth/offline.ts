import crypto from 'node:crypto';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,16}$/;

/**
 * Validates a Minecraft player name (3-16 chars, ASCII letters, digits, underscore).
 */
export function validateMinecraftUsername(username: string): string | null {
  const trimmed = username.trim();
  if (!trimmed) {
    return 'Digite um nick para jogar.';
  }
  if (trimmed.length < 3 || trimmed.length > 16) {
    return 'O nick deve ter entre 3 e 16 caracteres.';
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return 'Use apenas letras, números e underline (_) no nick.';
  }
  return null;
}

/**
 * Computes Minecraft's deterministic UUID v3 for offline accounts:
 * MD5("OfflinePlayer:" + username) with RFC 4122 version 3 and variant bits.
 */
export function computeOfflineUuid(username: string): string {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30; // version 3
  hash[8] = (hash[8] & 0x3f) | 0x80; // variant RFC 4122
  const hex = hash.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}
