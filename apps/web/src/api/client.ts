import { config } from '../config.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type GetToken = () => string | undefined;

interface FetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

/**
 * API'ye kimlik doğrulamalı istek atar ve yanıtı verilen şemayla doğrular.
 * Hata durumunda API'nin Türkçe mesajını taşıyan `ApiError` fırlatır.
 */
export async function apiFetch<T>(
  path: string,
  getToken: GetToken,
  parse: (data: unknown) => T,
  { method = 'GET', body }: FetchOptions = {},
): Promise<T> {
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('content-type', 'application/json');

  const res = await fetch(`${config.apiBaseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new ApiError(
      res.status,
      err?.error ?? 'unknown',
      err?.message ?? `İstek başarısız (${res.status})`,
    );
  }
  return parse(res.status === 204 ? undefined : await res.json());
}
