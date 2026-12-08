import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apcTheme } from './theme.js';

// jsdom ortamında import.meta.url dosya adresi değil; testler apps/web'de çalışır
const dir = join(process.cwd(), 'src/theme');
const tokens = JSON.parse(readFileSync(join(dir, 'tokens.json'), 'utf8')) as {
  color: { tokens: { name: string; value: string | { light: string; dark?: string } }[] };
};
const css = readFileSync(join(dir, 'tokens.css'), 'utf8');
const [light = '', dark = ''] = css.split("[data-mantine-color-scheme='dark']");

describe("tasarım token'ları", () => {
  it('tokens.css tokens.json ile güncel (pnpm --filter @cde/web tokens)', () => {
    for (const t of tokens.color.tokens) {
      const v = typeof t.value === 'string' ? { light: t.value } : t.value;
      expect(light).toContain(`--${t.name}: ${v.light};`);
      if (v.dark && v.dark !== v.light) expect(dark).toContain(`--${t.name}: ${v.dark};`);
    }
  });
  it("tema token'larla aynı birincil rengi kullanır ve büyük harf dönüşümü yapmaz", () => {
    const primary = tokens.color.tokens.find((t) => t.name === 'primary')?.value as {
      light: string;
      dark: string;
    };
    expect(apcTheme.colors?.ahen?.[7]).toBe(primary.light);
    expect(apcTheme.colors?.ahen?.[4]).toBe(primary.dark);
    expect(JSON.stringify(apcTheme.components)).not.toContain('uppercase');
  });
});
