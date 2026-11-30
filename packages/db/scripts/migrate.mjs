// `pnpm db:migrate --name x`: argümanları `prisma migrate dev`'e iletir, sonra client'ı üretir.
// (Prisma 7'de migrate dev client üretmez; `a && b` betiğinde argümanlar b'ye gider.)
import { spawnSync } from 'node:child_process';

const run = (args) => {
  const r = spawnSync('prisma', args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run(['migrate', 'dev', ...process.argv.slice(2)]);
run(['generate']);
