import dns from 'node:dns';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore on runtimes without setDefaultResultOrder
}

function formatNetworkError(url: string, err: unknown): Error {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // keep raw url
  }
  const errObj = err as { message?: string; code?: string; cause?: { code?: string; message?: string } };
  const code = errObj?.cause?.code || errObj?.code;
  const detail = errObj?.cause?.message || errObj?.message || String(err);
  const suffix = code && !detail.includes(code) ? `${code}: ${detail}` : detail;
  return new Error(`Falha de conexão com ${host} (${suffix})`);
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export async function fetchWithRetry(
  url: string,
  options: RequestInit & { timeoutMs?: number; attempts?: number } = {}
): Promise<Response> {
  const { timeoutMs = 20_000, attempts = 3, signal, ...init } = options;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const attemptSignal = signal ?? AbortSignal.timeout(timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: attemptSignal });
      if (!res.ok && isRetryableStatus(res.status) && attempt < attempts) {
        lastError = new Error(`HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (signal?.aborted) {
        throw err;
      }
      if (attempt < attempts) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  }

  throw formatNetworkError(url, lastError);
}

export async function fetchBufferWithRetry(
  url: string,
  options: RequestInit & { timeoutMs?: number; attempts?: number } = {}
): Promise<Buffer> {
  const { timeoutMs = 60_000, attempts = 4, signal, ...init } = options;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const attemptSignal = signal ?? AbortSignal.timeout(timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: attemptSignal });
      if (!res.ok) {
        if (isRetryableStatus(res.status) && attempt < attempts) {
          lastError = new Error(`HTTP ${res.status}`);
          await new Promise((r) => setTimeout(r, 400 * attempt));
          continue;
        }
        throw new Error(`HTTP ${res.status} ao baixar ${url}`);
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
      if (signal?.aborted) {
        throw err;
      }
      if (attempt < attempts) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }

  throw formatNetworkError(url, lastError);
}
