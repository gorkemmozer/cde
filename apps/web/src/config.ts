/** Ortam değerleri (.env → VITE_*); varsayılanlar docker-compose geliştirme ortamıyla aynıdır. */
export const config = {
  oidcAuthority: import.meta.env.VITE_OIDC_AUTHORITY ?? 'http://localhost:8180/realms/cde',
  oidcClientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? 'cde-web',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api',
};
