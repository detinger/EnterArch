// Loads scripts/perf.ts through Vite's module runner (TypeScript and TSX workspace sources
// need transforms that Node's type stripping does not cover) and runs the harness with
// jsdom's DOMParser for the exchange import (Node has none).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const jsdomVersion = JSON.parse(readFileSync(new URL('../node_modules/jsdom/package.json', import.meta.url), 'utf8')).version;
const { module } = await runnerImport('./scripts/perf.ts', { root, configFile: false, logLevel: 'warn' });
await module.main(process.argv.slice(2), {
  domParser: new (new JSDOM('').window.DOMParser)(),
  xmlParser: `jsdom ${jsdomVersion} DOMParser (much slower than the native parser in browsers)`,
});
