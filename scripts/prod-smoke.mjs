// Üretim yığını duman testi (dilim 1.8b). Yığın ayaktayken depo kökünden:
//   NODE_EXTRA_CA_CERTS=<caddy iç CA kökü> node scripts/prod-smoke.mjs <env-dosyası>
// Gerçek sertifikalı (Let's Encrypt) kurulumda CA değişkeni gerekmez. Bağımlılık yok.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const envFile = process.argv[2] ?? '.env.prod';
const env = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const APP = `https://${env.APP_HOST}`;
const AUTH = `https://${env.AUTH_HOST}`;
const FILES = `https://${env.FILES_HOST}`;

const expectHeader = (r, name, pattern) => {
  const v = r.headers.get(name);
  if (!v || !pattern.test(v)) throw new Error(`${name}: ${v ?? 'yok'}`);
};

const checks = [
  [
    'yalnızca Caddy port yayımlar (80/443)',
    async () => {
      const out = execFileSync(
        'docker',
        ['compose', '-p', 'cde-prod', 'ps', '--format', '{{.Service}} {{.Publishers}}'],
        { encoding: 'utf8' },
      );
      for (const line of out.trim().split('\n')) {
        const [service] = line.split(' ');
        // Biçim: "6379/tcp -> :0" (yayımlanmamış) veya "443/tcp -> 0.0.0.0:443" (yayımlanmış)
        const open = [...line.matchAll(/->\s*[^\s,\]]*:(\d+)/g)]
          .map((m) => m[1])
          .filter((p) => p !== '0');
        if (service !== 'caddy' && open.length) throw new Error(`${service}: ${open.join(',')}`);
        if (service === 'caddy' && open.some((p) => p !== '80' && p !== '443'))
          throw new Error(`caddy: ${open.join(',')}`);
      }
    },
  ],
  [
    'HTTP → HTTPS yönlendirmesi',
    async () => {
      const r = await fetch(`http://${env.APP_HOST}/`, { redirect: 'manual' });
      if (r.status !== 308 || !r.headers.get('location')?.startsWith(APP))
        throw new Error(`HTTP ${r.status} ${r.headers.get('location')}`);
    },
  ],
  [
    'uygulama: güvenlik başlıkları',
    async () => {
      const r = await fetch(`${APP}/`);
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      expectHeader(r, 'strict-transport-security', /max-age=\d{7,}/);
      expectHeader(r, 'x-content-type-options', /^nosniff$/);
      expectHeader(r, 'x-frame-options', /^DENY$/);
      expectHeader(r, 'content-security-policy', /frame-ancestors 'none'/);
      expectHeader(r, 'content-security-policy', new RegExp(`connect-src 'self' ${AUTH} ${FILES}`));
      if (r.headers.get('server')) throw new Error(`server başlığı: ${r.headers.get('server')}`);
      if (!(await r.text()).includes('/config.js')) throw new Error('index.html config.js yok');
    },
  ],
  [
    'uygulama: çalışma anı yapılandırması',
    async () => {
      const t = await (await fetch(`${APP}/config.js`)).text();
      if (!t.includes(`"oidcAuthority":"${AUTH}/realms/cde"`)) throw new Error(t);
    },
  ],
  [
    'API: sağlık (DB, Redis, iki bucket)',
    async () => {
      const r = await fetch(`${APP}/api/health`);
      const d = await r.json();
      if (r.status !== 200 || d.status !== 'ok') throw new Error(JSON.stringify(d));
    },
  ],
  [
    'API: token olmadan 401',
    async () => {
      const r = await fetch(`${APP}/api/projects`);
      if (r.status !== 401) throw new Error(`HTTP ${r.status}`);
    },
  ],
  [
    'Keycloak: issuer genel adres',
    async () => {
      const d = await (await fetch(`${AUTH}/realms/cde/.well-known/openid-configuration`)).json();
      if (d.issuer !== `${AUTH}/realms/cde`) throw new Error(`issuer ${d.issuer}`);
    },
  ],
  [
    'Keycloak: giriş sayfası APC temasıyla (U4)',
    async () => {
      const q = new URLSearchParams({
        client_id: 'cde-web',
        redirect_uri: `${APP}/`,
        response_type: 'code',
        scope: 'openid',
        code_challenge: 'smoke-test-challenge-0123456789abcdefghijklmno',
        code_challenge_method: 'S256',
      });
      const r = await fetch(`${AUTH}/realms/cde/protocol/openid-connect/auth?${q}`);
      const html = await r.text();
      if (!html.includes('<title>Sign in — APC</title>')) throw new Error(`HTTP ${r.status}`);
      const css = await fetch(new URL(/href="([^"]+apc\.css)"/.exec(html)?.[1] ?? 'x', AUTH));
      if (!css.ok) throw new Error(`tema CSS'i HTTP ${css.status}`);
    },
  ],
  [
    'Keycloak: yönetim konsolu izinli ağ dışından kapalı',
    async () => {
      const r = await fetch(`${AUTH}/admin/master/console/`);
      // Smoke, izinli ağın dışından çalıştırılır (CI'da ADMIN_ALLOW_CIDRS test aralığı)
      if (r.status !== 403) throw new Error(`HTTP ${r.status}`);
    },
  ],
  [
    'S3: anonim erişim kapalı, içerik betik çalıştıramaz',
    async () => {
      for (const bucket of ['cde-files', 'cde-derivatives']) {
        const r = await fetch(`${FILES}/${bucket}/`);
        if (r.status !== 403) throw new Error(`${bucket}: HTTP ${r.status}`);
        expectHeader(r, 'content-security-policy', /sandbox/);
      }
    },
  ],
  [
    'S3: CORS yalnızca uygulama adresine',
    async () => {
      const preflight = (origin) =>
        fetch(`${FILES}/cde-files/x`, {
          method: 'OPTIONS',
          headers: { Origin: origin, 'Access-Control-Request-Method': 'PUT' },
        });
      const ok = await preflight(APP);
      if (ok.headers.get('access-control-allow-origin') !== APP)
        throw new Error(`uygulama: ${ok.status}`);
      const other = await preflight('https://saldirgan.example');
      if (other.headers.get('access-control-allow-origin'))
        throw new Error('başka origin kabul edildi');
    },
  ],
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
