export type HttpFetch = typeof fetch;

export class UpstreamHttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(url: string, status: number, message?: string) {
    super(message ?? `Upstream request failed (${status}) for ${url}`);
    this.name = 'UpstreamHttpError';
    this.status = status;
    this.url = url;
  }
}

export async function fetchJsonWithTimeout<T>(
  httpFetch: HttpFetch,
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  try {
    const res = await httpFetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...init.headers,
      },
    });

    if (!res.ok) {
      throw new UpstreamHttpError(url, res.status);
    }

    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}
