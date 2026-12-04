import type { PublishBundle } from './types.ts';

/**
 * Safe single-file assembly (PLAN.md 2.9). The template is the inlined viewer build
 * (apps/viewer/dist/viewer-template.html); the bundle is embedded as JSON inside a
 * non-executable <script type="application/json"> block.
 */

/** Replaced by the escaped bundle JSON inside `<script type="application/json" id="enterarch-bundle">`. */
export const BUNDLE_PLACEHOLDER = '__ENTERARCH_BUNDLE__';
/** Replaced by the HTML-escaped project name inside `<title>`. */
export const TITLE_PLACEHOLDER = '__ENTERARCH_TITLE__';
/** Filled by scripts/inline-viewer.mjs at build time; must not survive into a template. */
export const CSP_PLACEHOLDER = '__ENTERARCH_CSP__';

const JSON_HTML_ESCAPES: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/**
 * Escape serialized JSON for embedding in an HTML <script> block. `<`, `>`, `&`,
 * U+2028 and U+2029 can only occur inside JSON strings, where the \uXXXX form is an
 * equivalent escape; so `</script>`, `<!--` and `]]>` can never close or alter the
 * block and JSON.parse returns exactly the original value.
 */
export function escapeJsonForHtml(json: string): string {
  return json.replace(/[<>&\u2028\u2029]/g, (ch) => JSON_HTML_ESCAPES[ch]);
}

/** Escape text for HTML text and attribute contexts. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function occurrences(haystack: string, needle: string): number[] {
  const at: number[] = [];
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) at.push(i);
  return at;
}

const BUNDLE_BLOCK = new RegExp(`<script\\b[^>]*\\bid="enterarch-bundle"[^>]*>${BUNDLE_PLACEHOLDER}</script>`);
const TITLE_BLOCK = new RegExp(`<title>${TITLE_PLACEHOLDER}</title>`);

/**
 * Fill the viewer template. Each placeholder must occur exactly once, in its expected
 * element, else this throws. Positions are located in the trusted template first and
 * the output is assembled by slicing, so text inside the bundle (even a literal
 * placeholder or `$&`) is never re-interpreted.
 */
export function assembleHtml(template: string, bundle: PublishBundle): string {
  const bundleAt = occurrences(template, BUNDLE_PLACEHOLDER);
  const titleAt = occurrences(template, TITLE_PLACEHOLDER);
  if (bundleAt.length !== 1) {
    throw new Error(`Viewer template must contain ${BUNDLE_PLACEHOLDER} exactly once (found ${bundleAt.length}).`);
  }
  if (titleAt.length !== 1) {
    throw new Error(`Viewer template must contain ${TITLE_PLACEHOLDER} exactly once (found ${titleAt.length}).`);
  }
  if (!BUNDLE_BLOCK.test(template)) {
    throw new Error(`Viewer template must place ${BUNDLE_PLACEHOLDER} directly inside <script type="application/json" id="enterarch-bundle">.`);
  }
  if (!TITLE_BLOCK.test(template)) {
    throw new Error(`Viewer template must place ${TITLE_PLACEHOLDER} directly inside <title>.`);
  }
  if (template.includes(CSP_PLACEHOLDER)) {
    throw new Error('Viewer template still contains the CSP placeholder; build it with scripts/inline-viewer.mjs.');
  }
  const json = escapeJsonForHtml(JSON.stringify(bundle));
  const title = escapeHtml(bundle.snapshot.projectName);
  const parts = [
    { at: bundleAt[0], length: BUNDLE_PLACEHOLDER.length, value: json },
    { at: titleAt[0], length: TITLE_PLACEHOLDER.length, value: title },
  ].sort((a, b) => a.at - b.at);
  let out = '';
  let cursor = 0;
  for (const part of parts) {
    out += template.slice(cursor, part.at) + part.value;
    cursor = part.at + part.length;
  }
  return out + template.slice(cursor);
}

/** File name for a published model, e.g. "campus-service-outage-2026-12-04.html" (local date). */
export function publishFileName(projectName: string, date: Date): string {
  if (Number.isNaN(date.getTime())) throw new RangeError('publishFileName needs a valid date.');
  const slug = projectName
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${slug || 'enterarch-model'}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.html`;
}
