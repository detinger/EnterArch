import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const TEMPLATE = fileURLToPath(new URL('../viewer/dist/viewer-template.html', import.meta.url));

/**
 * Exposes the separately built offline viewer (apps/viewer) as a string module.
 * The publisher injects the bundle into this template (PLAN.md 2.9).
 */
function viewerTemplate(): Plugin {
  const id = 'virtual:viewer-template';
  return {
    name: 'enterarch-viewer-template',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(resolved) {
      if (resolved !== `\0${id}`) return null;
      if (existsSync(TEMPLATE)) {
        this.addWatchFile(TEMPLATE);
        return `export default ${JSON.stringify(readFileSync(TEMPLATE, 'utf8'))}; export const available = true;`;
      }
      return 'export default ""; export const available = false;';
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), viewerTemplate()],
  worker: { format: 'es' },
  server: { port: 5180 },
});
