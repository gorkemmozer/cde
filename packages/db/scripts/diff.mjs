// `pnpm db:diff --name <ad>`: şema ile veritabanı arasındaki farkı yeni bir migration klasörüne yazar.
// `prisma migrate dev` etkileşimsiz ortamda (veri kaybı uyarısında) durduğu için kullanılır.
// Güvenlik: fark önce bellekte üretilir; boşsa veya veritabanına ulaşılamazsa klasör OLUŞTURULMAZ
// (boş migration'ın `db:deploy` ile "uygulandı" sayılması – roadmap §5.23/129, §5.25).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const i = process.argv.indexOf('--name');
const name = i > 0 ? process.argv[i + 1] : undefined;
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error('Kullanım: pnpm db:diff --name kucuk_harf_ad');
  process.exit(1);
}
const r = spawnSync(
  'prisma',
  [
    'migrate',
    'diff',
    '--from-config-datasource',
    '--to-schema',
    'prisma/schema.prisma',
    '--script',
  ],
  { encoding: 'utf8', shell: process.platform === 'win32' },
);
if (r.status !== 0) {
  console.error(r.stderr || r.stdout);
  console.error('migrate diff başarısız (veritabanı açık mı? `pnpm infra:up && pnpm db:deploy`)');
  process.exit(1);
}
const sql = r.stdout.trim();
if (!/\b(CREATE|ALTER|DROP)\b/.test(sql)) {
  console.error('Fark yok: migration oluşturulmadı.');
  process.exit(1);
}
const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const dir = `prisma/migrations/${stamp}_${name}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/migration.sql`, `${sql}\n`);
console.log(`${dir}/migration.sql yazıldı. Gözden geçirin, sonra: pnpm db:deploy && pnpm db:check`);
