import { config } from '../config.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type GetToken = () => string | undefined;

/** API'ye kimlik doğrulamalı istek atar ve yanıtı verilen şemayla doğrular. */
export async function apiFetch<T>(
  path: string,
  getToken: GetToken,
  parse: (data: unknown) => T,
  init: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);

  const res = await fetch(`${config.apiBaseUrl}${path}`, { ...init, headers });
  if (!res.ok) {
    throw new ApiError(res.status, `API ${res.status}: ${path}`);
  }
  return parse(await res.json());
}
