import { createRemoteJWKSet } from 'jose';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';

const config = loadConfig();
const infra = createInfraDeps(config);

const app = buildApp(
  {
    ...infra.deps,
    auth: {
      issuer: config.OIDC_ISSUER,
      audience: config.OIDC_AUDIENCE,
      getKey: createRemoteJWKSet(
        new URL(config.OIDC_JWKS_URL ?? `${config.OIDC_ISSUER}/protocol/openid-connect/certs`),
      ),
    },
    rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE,
  },
  {
    logger: { level: config.NODE_ENV === 'production' ? 'info' : 'debug' },
    // Sayı: önden kaç vekile güvenileceği (proxy-addr: sıra 0 = bağlantının kendisi)
    trustProxy:
      typeof config.TRUST_PROXY === 'number'
        ? (_address: string, hop: number) => hop < (config.TRUST_PROXY as number)
        : config.TRUST_PROXY,
  },
);

app.addHook('onClose', infra.close);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ port: config.API_PORT, host: config.API_HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
