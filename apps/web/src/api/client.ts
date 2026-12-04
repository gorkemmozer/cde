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

/** RFC 6266 `filename*` (UTF-8) ya da `filename` */
export function fileNameFrom(disposition: string | null, fallback: string): string {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '');
  if (star?.[1]) return decodeURIComponent(star[1]);
  const plain = /filename="([^"]+)"/i.exec(disposition ?? '');
  return plain?.[1] ?? fallback;
}

/**
 * Dosya döndüren istek (ör. Issue raporu): gövde JSON gönderilir, yanıt `Blob` ve dosya adıyla
 * döner. Hata yanıtı `apiFetch` gibi `ApiError` olur.
 */
export async function apiDownload(
  path: string,
  getToken: GetToken,
  body: unknown,
): Promise<{ blob: Blob; fileName: string }> {
  const headers = new Headers({ 'content-type': 'application/json' });
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  const res = await fetch(`${config.apiBaseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new ApiError(
      res.status,
      err?.error ?? 'unknown',
      err?.message ?? `İstek başarısız (${res.status})`,
    );
  }
  return {
    blob: await res.blob(),
    fileName: fileNameFrom(res.headers.get('content-disposition'), 'rapor'),
  };
}

/** Tarayıcıda dosyayı indirir */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * API'nin kimliksiz indirme yolunu (tek kullanımlık bilet, 2.10c) tarayıcıya açtırır. Yanıt
 * `attachment` olduğu için sayfa değişmez; dosya akışla iner.
 */
export function openDownload(path: string) {
  const a = document.createElement('a');
  a.href = `${config.apiBaseUrl}${path}`;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}
