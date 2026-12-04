#!/usr/bin/env node
/**
 * Fold the Vite viewer build into one self-contained template (PLAN.md 2.9):
 *
 *   apps/viewer/dist/index.html + assets/*.js + assets/*.css
 *     → apps/viewer/dist/viewer-template.html
 *
 * - CSS inlined in one <style>; JS inlined as one <script type="module"> (`</script` escaped).
 * - The CSP placeholder is filled with a restrictive policy that allows exactly that
 *   inline script by its SHA-256 hash; no network, no eval.
 * - License notices of the npm packages that actually ended up in the bundle (recorded by
 *   the vite.config.ts plugin in dist/bundled-packages.json) are embedded as JSON.
 * - Fails (non-zero exit) on a missing/duplicated placeholder or any external reference.
 *
 * Needs Node ≥ 22.18 (built-in TypeScript type stripping) to share escapeJsonForHtml with
 * @enterarch/publisher, so the notices are escaped with exactly the bundle's rules.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(ROOT, 'apps', 'viewer', 'dist');
const OUT = join(DIST, 'viewer-template.html');

function fail(message) {
  console.error(`inline-viewer: ${message}`);
  process.exit(1);
}

let publisher;
try {
  publisher = await import('../packages/publisher/src/html.ts');
} catch (err) {
  fail(`cannot load packages/publisher/src/html.ts (${err instanceof Error ? err.message : err}). Use Node ≥ 22.18, which strips TypeScript types natively.`);
}
const { escapeJsonForHtml, BUNDLE_PLACEHOLDER, TITLE_PLACEHOLDER, CSP_PLACEHOLDER } = publisher;

const count = (text, needle) => text.split(needle).length - 1;
const read = (path) => {
  if (!existsSync(path)) fail(`missing build output ${path}. Run "vite build" first.`);
  return readFileSync(path, 'utf8');
};
const assetPath = (ref) => {
  if (/^[a-z]+:/i.test(ref) || ref.startsWith('//')) fail(`external asset reference ${ref}`);
  const path = resolve(DIST, ref.replace(/^\.\//, '').replace(/^\//, ''));
  if (!path.startsWith(DIST)) fail(`asset reference outside dist: ${ref}`);
  return path;
};

let html = read(join(DIST, 'index.html'));

// ── Placeholders present exactly once in the HTML shell ──────────────────────
for (const placeholder of [BUNDLE_PLACEHOLDER, TITLE_PLACEHOLDER, CSP_PLACEHOLDER]) {
  const n = count(html, placeholder);
  if (n !== 1) fail(`dist/index.html must contain ${placeholder} exactly once (found ${n}).`);
}

// ── Locate the emitted script and stylesheet ─────────────────────────────────
const scriptTags = [...html.matchAll(/[ \t]*<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>[ \t]*\r?\n?/gi)];
if (scriptTags.length !== 1 || !/\btype="module"/i.test(scriptTags[0][0])) {
  fail(`expected exactly one external module script in dist/index.html, found ${scriptTags.length}.`);
}
const linkTags = [...html.matchAll(/[ \t]*<link\b[^>]*>[ \t]*\r?\n?/gi)].filter((m) => !/\brel="icon"/i.test(m[0]));
const styleLinks = linkTags.filter((m) => /\brel="stylesheet"/i.test(m[0]));
if (linkTags.length !== styleLinks.length) fail(`unexpected <link> elements: ${linkTags.map((m) => m[0].trim()).join(' ')}`);
if (styleLinks.length > 1) fail(`expected at most one stylesheet (cssCodeSplit: false), found ${styleLinks.length}.`);

let js = read(assetPath(scriptTags[0][1])).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
// An HTML parser ends a script at `</script` and treats `<!--` specially; neutralize both.
// `<\/script` and `\x3C!--` keep their meaning inside JS string, template and regex literals.
js = js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3C!--');
for (const placeholder of [BUNDLE_PLACEHOLDER, TITLE_PLACEHOLDER, CSP_PLACEHOLDER]) {
  if (js.includes(placeholder)) fail(`the viewer script contains the literal ${placeholder}; assembly would be ambiguous.`);
}

let css = '';
if (styleLinks.length === 1) {
  const href = /\bhref="([^"]+)"/i.exec(styleLinks[0][0])?.[1];
  if (!href) fail('stylesheet link without href');
  css = read(assetPath(href)).replace(/<\/(style)/gi, '<\\/$1').replace(/\/\*\$vite\$:\d+\*\/\s*/g, "").replace(/\/\*# sourceMappingURL=\S+\s*\*\/\s*$/, '');
}

// ── Third-party license notices for what is actually bundled ─────────────────
const bundled = JSON.parse(read(join(DIST, 'bundled-packages.json')));
const LICENSE_FILE = /^(licen[cs]e|copying)([.-].*)?$/i;
const notices = bundled.map((pkg) => {
  if (!pkg.dir || !existsSync(pkg.dir)) fail(`cannot find package directory for ${pkg.name}`);
  const manifest = JSON.parse(readFileSync(join(pkg.dir, 'package.json'), 'utf8'));
  const files = readdirSync(pkg.dir).filter((f) => LICENSE_FILE.test(f)).sort();
  if (files.length === 0) fail(`no LICENSE file in ${pkg.dir} for bundled package ${pkg.name}`);
  const notice = readdirSync(pkg.dir).filter((f) => /^notice(\.(md|txt))?$/i.test(f));
  const text = [...files, ...notice].map((f) => readFileSync(join(pkg.dir, f), 'utf8').trim()).join('\n\n');
  const license = typeof manifest.license === 'string' ? manifest.license : (manifest.license?.type ?? 'SEE LICENSE TEXT');
  return { name: pkg.name, version: manifest.version ?? pkg.version ?? '', license, text };
});
for (const required of ['react', 'react-dom', 'scheduler']) {
  if (!notices.some((n) => n.name === required)) fail(`expected ${required} among bundled packages; bundled: ${notices.map((n) => n.name).join(', ')}`);
}
const noticesJson = escapeJsonForHtml(JSON.stringify(notices));

// ── Assemble (function replacers: no `$` pattern interpretation) ─────────────
const scriptText = js;
html = html.replace(scriptTags[0][0], () => '');
if (styleLinks.length === 1) html = html.replace(styleLinks[0][0], () => '');
const headEnd = html.indexOf('</head>');
if (headEnd === -1 || count(html, '</head>') !== 1) fail('dist/index.html needs exactly one </head>');
const injected =
  (css ? `  <style>${css}</style>\n` : '') +
  `    <script type="application/json" id="enterarch-notices">${noticesJson}</script>\n` +
  `    <script type="module">${scriptText}</script>\n  `;
html = html.slice(0, headEnd) + injected + html.slice(headEnd);

const hash = createHash('sha256').update(scriptText, 'utf8').digest('base64');
const csp = [
  "default-src 'none'",
  `script-src 'sha256-${hash}'`,
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');
html = html.replace(CSP_PLACEHOLDER, () => csp);

// ── Verify ───────────────────────────────────────────────────────────────────
if (count(html, CSP_PLACEHOLDER) !== 0) fail('CSP placeholder survived');
for (const placeholder of [BUNDLE_PLACEHOLDER, TITLE_PLACEHOLDER]) {
  const n = count(html, placeholder);
  if (n !== 1) fail(`viewer-template.html must contain ${placeholder} exactly once (found ${n}).`);
}
if (!html.includes(`<script type="application/json" id="enterarch-bundle">${BUNDLE_PLACEHOLDER}</script>`)) fail('bundle placeholder is not inside its JSON script block');
if (!html.includes(`<title>${TITLE_PLACEHOLDER}</title>`)) fail('title placeholder is not inside <title>');
const external = [/\bsrc\s*=\s*["']?\s*(https?:)?\/\//i, /\bhref\s*=\s*["']?\s*(https?:)?\/\//i, /url\(\s*["']?\s*(https?:)?\/\//i, /@import\b/i];
for (const pattern of external) {
  const m = pattern.exec(html);
  if (m) fail(`external reference remains: …${html.slice(Math.max(0, m.index - 60), m.index + 80)}…`);
}
/** Opening tags of real script elements: skip over each script body to its end tag. */
function scriptElements(text) {
  const lower = text.toLowerCase();
  const tags = [];
  for (let i = lower.indexOf('<script'); i !== -1; i = lower.indexOf('<script', i)) {
    const close = text.indexOf('>', i);
    const end = lower.indexOf('</script', close);
    if (close === -1 || end === -1) fail('unterminated <script> element');
    tags.push(text.slice(i, close + 1));
    i = end + '</script'.length;
  }
  return tags;
}
const scriptOpen = scriptElements(html);
const expected = ['<script type="application/json" id="enterarch-bundle">', '<script type="application/json" id="enterarch-notices">', '<script type="module">'];
if (scriptOpen.length !== 3 || !expected.every((tag) => scriptOpen.includes(tag))) fail(`unexpected script elements: ${scriptOpen.join(' ')}`);
if (count(html.toLowerCase(), '</script') !== 3) fail('a script body contains an unescaped </script');
const moduleBody = html.slice(html.indexOf('<script type="module">') + '<script type="module">'.length, html.indexOf('</script>', html.indexOf('<script type="module">')));
if (moduleBody !== scriptText) fail('inline module script was altered during assembly; CSP hash would not match');

writeFileSync(OUT, html, 'utf8');
const bytes = Buffer.byteLength(html, 'utf8');
console.log(`inline-viewer: wrote ${OUT}`);
console.log(`inline-viewer: template ${bytes} bytes (${(bytes / 1024).toFixed(1)} KiB): script ${Buffer.byteLength(scriptText)} B, style ${Buffer.byteLength(css)} B, notices ${notices.length} (${notices.map((n) => `${n.name}@${n.version}`).join(', ')})`);
console.log(`inline-viewer: script-src 'sha256-${hash}'`);
