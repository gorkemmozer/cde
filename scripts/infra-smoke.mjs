// Altyapı duman testi: `pnpm infra:up` sonrası servislerin gerçekten doğru yapılandırıldığını doğrular.
// Bağımlılık yok; Node 22 fetch kullanır. Kullanım: pnpm infra:smoke
const env = process.env;
const S3 = env.S3_ENDPOINT ?? 'http://localhost:8333';
const ISSUER = env.OIDC_ISSUER ?? 'http://localhost:8180/realms/cde';
const BUCKETS = [
  env.S3_BUCKET_FILES ?? 'cde-files',
  env.S3_BUCKET_DERIVATIVES ?? 'cde-derivatives',
];
const ORIGIN = 'http://localhost:5173';

const checks = [
  [
    'Keycloak: cde realm issuer',
    async () => {
      const d = await (await fetch(`${ISSUER}/.well-known/openid-configuration`)).json();
      if (d.issuer !== ISSUER) throw new Error(`issuer ${d.issuer}`);
    },
  ],
  ...BUCKETS.flatMap((b) => [
    [
      `S3: ${b} anonim erişime kapalı`,
      async () => {
        const r = await fetch(`${S3}/${b}/`);
        if (r.status !== 403) throw new Error(`HTTP ${r.status}`);
      },
    ],
    [
      `S3: ${b} CORS (${ORIGIN})`,
      async () => {
        const r = await fetch(`${S3}/${b}/x`, {
          method: 'OPTIONS',
          headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'PUT' },
        });
        if (r.headers.get('access-control-allow-origin') !== ORIGIN)
          throw new Error(`HTTP ${r.status}`);
      },
    ],
  ]),
];

let failed = 0;
for (const [name, fn] of checks) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`✗ ${name}: ${e instanceof Error ? e.message : e}`);
  }
}
process.exit(failed ? 1 : 0);
