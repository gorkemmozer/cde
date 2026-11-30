import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  // Workspace paketleri TS kaynağı olarak dışa açılır; çıktıya gömülmeli.
  noExternal: [/^@cde\//],
});
