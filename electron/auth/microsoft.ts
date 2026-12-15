import type { DeviceCodePrompt } from '../../shared/types';

/**
 * Microsoft / Xbox Live / Minecraft Services authentication client
 * identifying directly as the Tenkaichi Launcher Azure App (Client ID).
 */
const OAUTH_DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const OAUTH_TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const XBL_AUTH_URL = 'https://user.auth.xboxlive.com/user/authenticate';
const XSTS_AUTH_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize';
const MC_LOGIN_XBOX_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox';
const MC_ENTITLEMENTS_URL = 'https://api.minecraftservices.com/entitlements/mcstore';
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile';
const OAUTH_SCOPE = 'XboxLive.SignIn XboxLive.offline_access';

export interface MicrosoftAuthBundle {
  msaAccessToken: string;
  msaRefreshToken: string;
  msaExpiresAt: number;
  mcAccessToken: string;
  mcExpiresAt: number;
  uuid: string;
  username: string;
  skinUrl?: string;
  ownsMinecraft: boolean;
}

interface TokenResponse {
  token_type: string;
  scope: string;
  expires_in: number;
  access_token: string;
  refresh_token?: string;
  error?: string;
  error_description?: string;
}

export async function startDeviceCodeFlow(clientId: string): Promise<DeviceCodePrompt> {
  const cleanClientId = clientId.trim();
  if (!cleanClientId) {
    throw new Error(
      'Configure o Client ID do App Azure "Tenkaichi Launcher" em Configurações -> Microsoft Client ID (portal.azure.com -> Registros de Aplicativo) para se identificar como Tenkaichi Launcher na Microsoft.'
    );
  }
  const body = new URLSearchParams({
    client_id: cleanClientId,
    scope: OAUTH_SCOPE,
  });

  const res = await fetch(OAUTH_DEVICE_CODE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json()) as {
    user_code?: string;
    device_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    message?: string;
    error_description?: string;
  };

  if (!res.ok || !data.device_code || !data.user_code) {
    throw new Error(data.error_description || 'Falha ao iniciar login Microsoft (Device Code).');
  }

  return {
    userCode: data.user_code,
    deviceCode: data.device_code,
    verificationUri: data.verification_uri || 'https://www.microsoft.com/link',
    expiresIn: data.expires_in || 900,
    interval: data.interval || 5,
    message: data.message || `Acesse ${data.verification_uri || 'https://www.microsoft.com/link'} e insira o código ${data.user_code}.`,
  };
}

export async function pollDeviceCodeToMinecraft(
  clientId: string,
  deviceCode: string,
  intervalSec: number,
  signal?: AbortSignal
): Promise<MicrosoftAuthBundle> {
  const pollDelayMs = Math.max(2000, intervalSec * 1000);
  const deadline = Date.now() + 10 * 60 * 1000;

  while (Date.now() < deadline) {
    if (signal?.aborted) {
      throw new Error('Login Microsoft cancelado.');
    }

    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId,
      device_code: deviceCode,
    });

    const res = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal,
    });

    const data = (await res.json()) as TokenResponse;
    if (res.ok && data.access_token) {
      return exchangeMsaTokenForMinecraft(data.access_token, data.refresh_token || '', data.expires_in || 3600);
    }

    if (data.error === 'authorization_pending') {
      await sleep(pollDelayMs, signal);
      continue;
    }
    if (data.error === 'slow_down') {
      await sleep(pollDelayMs + 5000, signal);
      continue;
    }
    if (data.error === 'expired_token') {
      throw new Error('O código expirou. Gere um novo código e tente novamente.');
    }
    if (data.error === 'authorization_declined') {
      throw new Error('Autorização negada na conta Microsoft.');
    }
    throw new Error(data.error_description || data.error || 'Erro ao aguardar autorização Microsoft.');
  }

  throw new Error('Tempo esgotado aguardando confirmação da conta Microsoft.');
}

export async function refreshMinecraftAccount(
  clientId: string,
  refreshToken: string
): Promise<MicrosoftAuthBundle> {
  const body = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
    scope: OAUTH_SCOPE,
  });

  const res = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await res.json()) as TokenResponse;
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || 'Sessão Microsoft expirada. Faça login novamente.');
  }
  return exchangeMsaTokenForMinecraft(
    data.access_token,
    data.refresh_token || refreshToken,
    data.expires_in || 3600
  );
}

async function readJsonSafe<T>(res: Response): Promise<{ data: T; raw: string }> {
  const raw = await res.text();
  if (!raw) return { data: {} as T, raw: '' };
  try {
    return { data: JSON.parse(raw) as T, raw };
  } catch {
    return { data: {} as T, raw };
  }
}

async function exchangeMsaTokenForMinecraft(
  msaAccessToken: string,
  msaRefreshToken: string,
  msaExpiresInSec: number
): Promise<MicrosoftAuthBundle> {
  // 1. Xbox Live Authenticate
  const xblRes = await fetch(XBL_AUTH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: `d=${msaAccessToken}`,
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    }),
  });
  const { data: xbl, raw: xblRaw } = await readJsonSafe<{
    Token?: string;
    DisplayClaims?: { xui?: Array<{ uhs?: string }> };
    Message?: string;
  }>(xblRes);
  const xblToken = xbl.Token;
  const uhs = xbl.DisplayClaims?.xui?.[0]?.uhs;
  if (!xblRes.ok || !xblToken || !uhs) {
    throw new Error(`[XBL ${xblRes.status}] ${xbl.Message || xblRaw.slice(0, 140) || 'Falha na autenticação Xbox Live.'}`);
  }

  // 2. XSTS Token
  const xstsRes = await fetch(XSTS_AUTH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      Properties: {
        SandboxId: 'RETAIL',
        UserTokens: [xblToken],
      },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
  });
  const { data: xsts, raw: xstsRaw } = await readJsonSafe<{
    Token?: string;
    XErr?: number;
    Message?: string;
  }>(xstsRes);
  if (!xstsRes.ok || !xsts.Token) {
    if (xsts.XErr === 2148916233) {
      throw new Error('Esta conta Microsoft não possui perfil Xbox criado. Crie um Gamertag em xbox.com.');
    }
    if (xsts.XErr === 2148916238) {
      throw new Error('Conta de menor de idade precisa ser adicionada a uma família Microsoft.');
    }
    throw new Error(`[XSTS ${xstsRes.status}] ${xsts.Message || xstsRaw.slice(0, 140) || 'Falha na autorização XSTS.'}`);
  }

  // 3. Minecraft Services Login
  const mcRes = await fetch(MC_LOGIN_XBOX_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      identityToken: `XBL3.0 x=${uhs};${xsts.Token}`,
    }),
  });
  const { data: mcData, raw: mcRaw } = await readJsonSafe<{
    access_token?: string;
    expires_in?: number;
    errorMessage?: string;
  }>(mcRes);
  if (!mcRes.ok || !mcData.access_token) {
    throw new Error(`[MC ${mcRes.status}] ${mcData.errorMessage || mcRaw.slice(0, 140) || 'Falha ao autenticar no Minecraft Services.'}`);
  }

  // 4. Entitlements check
  let ownsMinecraft = true;
  try {
    const entRes = await fetch(MC_ENTITLEMENTS_URL, {
      headers: { Authorization: `Bearer ${mcData.access_token}` },
    });
    if (entRes.ok) {
      const { data: ent } = await readJsonSafe<{ items?: Array<{ name: string }> }>(entRes);
      ownsMinecraft = Boolean(
        ent.items?.some((item) => item.name === 'game_minecraft' || item.name === 'product_minecraft')
      );
    }
  } catch {
    // Non-fatal; profile endpoint below is authoritative for playable profile
  }

  // 5. Minecraft Profile
  const profRes = await fetch(MC_PROFILE_URL, {
    headers: { Authorization: `Bearer ${mcData.access_token}` },
  });
  if (profRes.status === 404) {
    throw new Error('Esta conta Microsoft não possui licença de Minecraft Java Edition. Use o modo Pirata se não tiver original.');
  }
  const { data: profile, raw: profRaw } = await readJsonSafe<{
    id?: string;
    name?: string;
    skins?: Array<{ url?: string; state?: string }>;
    errorMessage?: string;
  }>(profRes);
  if (!profRes.ok || !profile.id || !profile.name) {
    throw new Error(`[PROFILE ${profRes.status}] ${profile.errorMessage || profRaw.slice(0, 140) || 'Não foi possível obter o perfil do Minecraft.'}`);
  }

  const dashedUuid = formatDashedUuid(profile.id);
  const activeSkin = profile.skins?.find((s) => s.state === 'ACTIVE')?.url || profile.skins?.[0]?.url;
  const now = Date.now();

  return {
    msaAccessToken: msaAccessToken,
    msaRefreshToken: msaRefreshToken,
    msaExpiresAt: now + msaExpiresInSec * 1000,
    mcAccessToken: mcData.access_token,
    mcExpiresAt: now + (mcData.expires_in || 86400) * 1000,
    uuid: dashedUuid,
    username: profile.name,
    skinUrl: activeSkin,
    ownsMinecraft,
  };
}

export function formatDashedUuid(raw: string): string {
  const clean = raw.replace(/-/g, '').trim();
  if (clean.length !== 32) return raw;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20, 32)}`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error('Login Microsoft cancelado.'));
      };
      if (signal.aborted) {
        clearTimeout(timer);
        reject(new Error('Login Microsoft cancelado.'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}
