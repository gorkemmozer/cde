/** Çalışma anı yapılandırması: üretimde `/config.js` (Caddy) ile verilir; tek imaj her kurulumda çalışır */
interface RuntimeConfig {
  oidcAuthority?: string;
  oidcClientId?: string;
  apiBaseUrl?: string;
}

declare global {
  interface Window {
    __CDE_CONFIG__?: RuntimeConfig;
  }
}

const runtime: RuntimeConfig = (typeof window !== 'undefined' && window.__CDE_CONFIG__) || {};

/**
 * Öncelik: `/config.js` → .env (VITE_*) → docker-compose geliştirme varsayılanları.
 */
export const config = {
  oidcAuthority:
    runtime.oidcAuthority ||
    (import.meta.env.VITE_OIDC_AUTHORITY ?? 'http://localhost:8180/realms/cde'),
  oidcClientId: runtime.oidcClientId || (import.meta.env.VITE_OIDC_CLIENT_ID ?? 'cde-web'),
  apiBaseUrl: runtime.apiBaseUrl || (import.meta.env.VITE_API_BASE_URL ?? '/api'),
};
