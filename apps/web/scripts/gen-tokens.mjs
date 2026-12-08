// tokens.json (APC Tasarım Sistemi 2) → src/theme/tokens.css. Çalıştır: pnpm --filter @cde/web tokens
// Açık tema :root; koyu tema Mantine'in `data-mantine-color-scheme="dark"` özniteliğinde.
import { readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../src/theme/', import.meta.url);
const t = JSON.parse(readFileSync(new URL('tokens.json', dir), 'utf8'));
const light = [];
const dark = [];
const add = (name, value) => {
  if (typeof value === 'object' && value !== null) {
    light.push(`  --${name}: ${value.light};`);
    if (value.dark !== undefined && value.dark !== value.light)
      dark.push(`  --${name}: ${value.dark};`);
  } else light.push(`  --${name}: ${value};`);
};
for (const tok of t.color.tokens) add(tok.name, tok.value);
for (const fam of ['spacing', 'radius', 'shadow', 'size', 'layer'])
  for (const tok of t[fam]?.tokens ?? []) add(tok.name, tok.value);
light.push(`  --font-sans: ${t.type.families.sans};`, `  --font-mono: ${t.type.families.mono};`);
for (const g of t.type.groups)
  for (const s of g.styles) {
    light.push(
      `  --text-${s.name}-size: ${s.fontSize};`,
      `  --text-${s.name}-line: ${s.lineHeight};`,
    );
    light.push(`  --text-${s.name}-weight: ${s.fontWeight};`);
  }
const css = `/* Ahen Project Center — generated from tokens.json (scripts/gen-tokens.mjs); do not edit */
:root {
${light.join('\n')}
}

:root[data-mantine-color-scheme='dark'],
[data-theme='dark'] {
${dark.join('\n')}
}
`;
writeFileSync(new URL('tokens.css', dir), css);
console.log(`tokens.css: ${light.length} değişken, ${dark.length} koyu`);
