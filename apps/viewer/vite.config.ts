import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Offline viewer build (PLAN.md 2.9). One JS chunk, one CSS file, every asset inlined;
 * scripts/inline-viewer.mjs then folds them into dist/viewer-template.html.
 */

interface BundledPackage {
  name: string;
  version: string;
  /** Package directory, for reading LICENSE files. */
  dir: string;
  /** Rendered bytes contributed to the bundle. */
  bytes: number;
}

/** Directory of an npm package given any file path inside it. */
function packageDir(path: string): { name: string; dir: string } | undefined {
  const marker = '/node_modules/';
  const at = path.lastIndexOf(marker);
  if (at === -1) return undefined;
  const parts = path.slice(at + marker.length).split('/');
  const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
  return { name, dir: path.slice(0, at + marker.length) + name };
}

/**
 * Record which npm packages actually end up in the bundle (modules with rendered code),
 * so the inline step can embed exactly their license notices.
 */
function bundledPackages(): Plugin {
  const require = createRequire(import.meta.url);
  return {
    name: 'enterarch-bundled-packages',
    apply: 'build',
    generateBundle(_options, bundle) {
      const packages = new Map<string, BundledPackage>();
      const add = (pkg: { name: string; dir: string }, bytes: number) => {
        const current = packages.get(pkg.name);
        if (current) {
          current.bytes += bytes;
          return;
        }
        const manifest = JSON.parse(readFileSync(join(pkg.dir, 'package.json'), 'utf8')) as { version?: string };
        packages.set(pkg.name, { ...pkg, version: manifest.version ?? '', bytes });
      };
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const [id, info] of Object.entries(chunk.modules)) {
          if (info.renderedLength === 0) continue;
          const path = id.replace(/\\/g, '/').replace(/\?.*$/, '');
          const pkg = packageDir(path);
          if (pkg) add(pkg, info.renderedLength);
          else if (path.startsWith('\0') && path.includes('rolldown')) {
            // Bundler runtime helpers (CommonJS interop) are rolldown code.
            const dir = packageDir(require.resolve('rolldown').replace(/\\/g, '/'));
            if (dir) add(dir, info.renderedLength);
          }
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: 'bundled-packages.json',
        source: `${JSON.stringify([...packages.values()].sort((a, b) => a.name.localeCompare(b.name)), null, 2)}\n`,
      });
    },
  };
}

/**
 * Development only: the CSP placeholder is filled by scripts/inline-viewer.mjs after the
 * build. The dev server needs inline scripts (React refresh), so drop the unfilled meta.
 */
function devWithoutCsp(): Plugin {
  return {
    name: 'enterarch-dev-without-csp',
    apply: 'serve',
    transformIndexHtml: (html) => html.replace(/\s*<meta http-equiv="Content-Security-Policy" content="__ENTERARCH_CSP__" \/>/, ''),
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), bundledPackages(), devWithoutCsp()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    sourcemap: false,
    reportCompressedSize: false,
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});
