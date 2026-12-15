import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AccountMode } from '../../shared/types';

export interface LauncherSessionFilePayload {
  mode: AccountMode;
  username: string;
  uuid: string;
  password: string;
  autoRegister: boolean;
  token: string;
  timestamp: number;
}

/**
 * Computes the exact HMAC-SHA256 token expected by TenkaichiGeral's LauncherBridgeConfig.java:
 * payload = `tenkaichi:${username.toLowerCase()}:${mode}:${timestampSeconds}`
 */
export function computeBridgeToken(
  username: string,
  mode: AccountMode,
  timestampSeconds: number,
  secret: string
): string {
  const payload = `tenkaichi:${username.trim().toLowerCase()}:${mode.trim().toLowerCase()}:${timestampSeconds}`;
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export interface PreparedBridgeSession {
  sessionFilePath: string;
  jvmArgs: string[];
  cleanup: () => void;
}

export function createEphemeralLauncherSession(params: {
  mode: AccountMode;
  username: string;
  uuid: string;
  password?: string;
  secret: string;
  sessionDir?: string;
}): PreparedBridgeSession {
  const timestamp = Math.floor(Date.now() / 1000);
  const token = computeBridgeToken(params.username, params.mode, timestamp, params.secret);
  const payload: LauncherSessionFilePayload = {
    mode: params.mode,
    username: params.username,
    uuid: params.uuid,
    password: params.password || '',
    autoRegister: true,
    token,
    timestamp,
  };

  const dir = params.sessionDir || os.tmpdir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `tenkaichi_session_${crypto.randomBytes(8).toString('hex')}.json`;
  const sessionFilePath = path.join(dir, fileName);
  fs.writeFileSync(sessionFilePath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });

  return {
    sessionFilePath,
    jvmArgs: [
      '-Dtenkaichi.launcher=true',
      `-Dtenkaichi.launcher.sessionFile=${sessionFilePath}`,
    ],
    cleanup: () => {
      try {
        if (fs.existsSync(sessionFilePath)) {
          fs.unlinkSync(sessionFilePath);
        }
      } catch {
        // ignore cleanup failures
      }
    },
  };
}
