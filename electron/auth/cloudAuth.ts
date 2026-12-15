export interface CloudAuthResult {
  id: string;
  username: string;
  uuid: string;
  token: string;
  hasEmail?: boolean;
  twoFactorEnabled?: boolean;
  requires2fa?: boolean;
  challengeId?: string;
  maskedEmail?: string;
}

export interface CloudSecurityStatus {
  hasEmail: boolean;
  maskedEmail: string | null;
  twoFactorEnabled: boolean;
}

export class CloudAuthError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'CloudAuthError';
    this.status = status;
  }
}

async function postJson<T>(
  apiUrl: string,
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs = 10000
): Promise<T> {
  const base = apiUrl.trim().replace(/\/+$/, '');
  if (!base.startsWith('https://')) {
    throw new Error('Endereço de autenticação inválido (HTTPS obrigatório).');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new CloudAuthError(data.error || `Falha na autenticação (${res.status}).`, res.status);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function cloudRegisterAccount(
  apiUrl: string,
  username: string,
  password: string,
  email?: string
): Promise<CloudAuthResult> {
  const data = await postJson<Partial<CloudAuthResult>>(apiUrl, '/v1/auth/register', {
    username,
    password,
    ...(email ? { email: email.trim() } : {}),
  });
  if (!data.username || !data.uuid || !data.token || !data.id) {
    throw new CloudAuthError('Resposta inválida do servidor de autenticação.', 502);
  }
  return {
    id: data.id,
    username: data.username,
    uuid: data.uuid,
    token: data.token,
    hasEmail: typeof data.hasEmail === 'boolean' ? data.hasEmail : Boolean(email),
  };
}

export async function cloudLoginAccount(
  apiUrl: string,
  username: string,
  password: string
): Promise<CloudAuthResult> {
  const data = await postJson<Partial<CloudAuthResult>>(apiUrl, '/v1/auth/login', {
    username,
    password,
  });
  if (data.requires2fa && data.challengeId) {
    return {
      id: '',
      username: username.trim(),
      uuid: '',
      token: '',
      requires2fa: true,
      challengeId: data.challengeId,
      maskedEmail: data.maskedEmail || '***',
    };
  }
  if (!data.username || !data.uuid || !data.token || !data.id) {
    throw new CloudAuthError('Resposta inválida do servidor de autenticação.', 502);
  }
  return {
    id: data.id,
    username: data.username,
    uuid: data.uuid,
    token: data.token,
    hasEmail: typeof data.hasEmail === 'boolean' ? data.hasEmail : undefined,
    twoFactorEnabled: typeof data.twoFactorEnabled === 'boolean' ? data.twoFactorEnabled : undefined,
  };
}

export async function cloudVerifyTwoFactorLogin(
  apiUrl: string,
  challengeId: string,
  code: string
): Promise<CloudAuthResult> {
  const data = await postJson<Partial<CloudAuthResult>>(apiUrl, '/v1/auth/verify-2fa', {
    challengeId: challengeId.trim(),
    code: code.trim(),
  });
  if (!data.username || !data.uuid || !data.token || !data.id) {
    throw new CloudAuthError('Resposta inválida do servidor de autenticação.', 502);
  }
  return {
    id: data.id,
    username: data.username,
    uuid: data.uuid,
    token: data.token,
    hasEmail: typeof data.hasEmail === 'boolean' ? data.hasEmail : true,
    twoFactorEnabled: typeof data.twoFactorEnabled === 'boolean' ? data.twoFactorEnabled : true,
  };
}

export async function cloudGetAccountSecurityStatus(
  apiUrl: string,
  username: string,
  password: string
): Promise<CloudSecurityStatus> {
  const data = await postJson<Partial<CloudSecurityStatus>>(apiUrl, '/v1/auth/account-security', {
    username: username.trim(),
    password,
  });
  return {
    hasEmail: Boolean(data.hasEmail),
    maskedEmail: data.maskedEmail || null,
    twoFactorEnabled: Boolean(data.twoFactorEnabled),
  };
}

export async function cloudRequestEmailChange(
  apiUrl: string,
  username: string,
  password: string,
  newEmail: string
): Promise<{ ok: boolean; maskedEmail: string }> {
  const data = await postJson<{ ok?: boolean; maskedEmail?: string }>(
    apiUrl,
    '/v1/auth/request-email-change',
    { username: username.trim(), password, newEmail: newEmail.trim() }
  );
  return { ok: Boolean(data.ok), maskedEmail: data.maskedEmail || newEmail.trim() };
}

export async function cloudConfirmEmailChange(
  apiUrl: string,
  username: string,
  password: string,
  newEmail: string,
  code: string
): Promise<{ ok: boolean; maskedEmail: string }> {
  const data = await postJson<{ ok?: boolean; maskedEmail?: string }>(
    apiUrl,
    '/v1/auth/confirm-email-change',
    { username: username.trim(), password, newEmail: newEmail.trim(), code: code.trim() }
  );
  return { ok: Boolean(data.ok), maskedEmail: data.maskedEmail || newEmail.trim() };
}

export async function cloudToggleTwoFactor(
  apiUrl: string,
  username: string,
  password: string,
  enabled: boolean
): Promise<{ ok: boolean; twoFactorEnabled: boolean }> {
  const data = await postJson<{ ok?: boolean; twoFactorEnabled?: boolean }>(
    apiUrl,
    '/v1/auth/toggle-2fa',
    { username: username.trim(), password, enabled }
  );
  return { ok: Boolean(data.ok), twoFactorEnabled: Boolean(data.twoFactorEnabled) };
}

export async function cloudChangePassword(
  apiUrl: string,
  username: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  const data = await postJson<{ ok?: boolean }>(apiUrl, '/v1/auth/change-password', {
    username: username.trim(),
    currentPassword,
    newPassword,
  });
  return { ok: Boolean(data.ok) };
}

export async function cloudDeleteAccount(
  apiUrl: string,
  username: string,
  password: string,
  confirmUsername: string
): Promise<{ ok: boolean }> {
  const data = await postJson<{ ok?: boolean }>(apiUrl, '/v1/auth/delete-account', {
    username: username.trim(),
    password,
    confirmUsername: confirmUsername.trim(),
  });
  return { ok: Boolean(data.ok) };
}

export async function cloudLinkAccountEmail(
  apiUrl: string,
  username: string,
  password: string,
  email: string
): Promise<CloudAuthResult> {
  const data = await postJson<Partial<CloudAuthResult>>(apiUrl, '/v1/auth/link-email', {
    username: username.trim(),
    password,
    email: email.trim(),
  });
  if (!data.username || !data.uuid || !data.token || !data.id) {
    throw new CloudAuthError('Resposta inválida do servidor de autenticação.', 502);
  }
  return {
    id: data.id,
    username: data.username,
    uuid: data.uuid,
    token: data.token,
    hasEmail: true,
  };
}

export async function cloudRequestPasswordResetCode(
  apiUrl: string,
  email: string
): Promise<{ ok: boolean; message: string }> {
  const data = await postJson<{ ok?: boolean; message?: string }>(apiUrl, '/v1/auth/request-reset', {
    email: email.trim(),
  });
  return {
    ok: Boolean(data.ok),
    message: data.message || 'Se o e-mail estiver cadastrado, enviamos um código de 6 dígitos.',
  };
}

export async function cloudConfirmPasswordResetCode(
  apiUrl: string,
  email: string,
  code: string,
  newPassword: string
): Promise<CloudAuthResult> {
  const data = await postJson<Partial<CloudAuthResult>>(apiUrl, '/v1/auth/confirm-reset', {
    email: email.trim(),
    code: code.trim(),
    newPassword,
  });
  if (!data.username || !data.uuid || !data.token || !data.id) {
    throw new CloudAuthError('Resposta inválida do servidor de autenticação.', 502);
  }
  return { id: data.id, username: data.username, uuid: data.uuid, token: data.token, hasEmail: true };
}
