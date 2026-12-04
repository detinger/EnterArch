import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXCHANGE_SCHEMA_31, parseExchangeXml, type ExchangeModel, type ParseResult } from '../src/index.ts';

// Plain string paths: under the jsdom environment the global URL is jsdom's, not Node's.
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const FIXTURES = join(ROOT, 'tests', 'fixtures', 'exchange');
export const XSD_DIR = join(ROOT, 'conformance', 'cache', 'xsd', '3.1');
export const CATALOG = join(XSD_DIR, 'catalog.xml');
export const ENTRY_XSD = join(XSD_DIR, 'archimate3_Diagram.xsd');
export const EXT_XSD = join(FIXTURES, 'ext', 'enterarch-test-extension.xsd');

/** Schema-valid fixtures that must round-trip. */
export const VALID_FIXTURES = ['ferry-cooperative.xml', 'unicode-long-names.xml', 'extensions.xml'] as const;
/** Fixtures that need the test extension schema in addition to the exchange XSDs. */
export const EXTENSION_FIXTURES: readonly string[] = ['extensions.xml'];
export const INVALID_FIXTURES = [
  'invalid-dangling-refs.xml',
  'invalid-duplicate-ids.xml',
  'invalid-unknown-type.xml',
  'invalid-doctype-entity.xml',
  'invalid-wrong-namespace.xml',
  'invalid-not-xml.xml',
  'invalid-schema-structure.xml',
] as const;

export const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

/** Parses with the environment's DOMParser (test files that parse use the jsdom environment). */
export function parse(text: string, opts: { maxBytes?: number } = {}): ParseResult {
  return parseExchangeXml(text, opts);
}

export function parseOk(name: string): ExchangeModel {
  const result = parse(fixture(name));
  if (!result.ok || !result.model) throw new Error(`${name}: ${JSON.stringify(result.issues.filter((i) => i.severity === 'error'))}`);
  return result.model;
}

/* ── XSD validation with xmllint against the locally cached, pinned XSDs ── */

function xmllintAvailable(): boolean {
  try {
    execFileSync('xmllint', ['--version'], { stdio: ['ignore', 'pipe', 'pipe'] });
    return true;
  } catch {
    return false;
  }
}

function cacheProblem(): string | null {
  if (!existsSync(CATALOG)) return 'XSD cache missing (run npm run fetch:xsd)';
  for (const f of EXCHANGE_SCHEMA_31.files) {
    const p = join(XSD_DIR, f.name);
    if (!existsSync(p)) return `${f.name} missing from the XSD cache (run npm run fetch:xsd)`;
    if (createHash('sha256').update(readFileSync(p)).digest('hex') !== f.sha256) return `${f.name} in the XSD cache does not match its pin`;
  }
  return null;
}

/** Null when the XSD suite can run; otherwise why it is skipped. */
export const XSD_SKIP_REASON: string | null = cacheProblem() ?? (xmllintAvailable() ? null : 'xmllint not available on PATH');

let workDir: string | null = null;
function scratch(): string {
  workDir ??= mkdtempSync(join(tmpdir(), 'enterarch-io-xsd-'));
  return workDir;
}

/** Schema that imports the exchange XSDs and the test extension schema. */
function extensionWrapper(): string {
  const path = join(scratch(), 'wrapper.xsd');
  if (!existsSync(path)) {
    const url = (p: string) => `file://${p.split('\\').join('/')}`;
    writeFileSync(
      path,
      `<?xml version="1.0" encoding="UTF-8"?>\n<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">\n  <xs:import namespace="http://www.opengroup.org/xsd/archimate/3.0/" schemaLocation="${url(ENTRY_XSD)}"/>\n  <xs:import namespace="urn:x-enterarch:test-extension" schemaLocation="${url(EXT_XSD)}"/>\n</xs:schema>\n`,
    );
  }
  return path;
}

export interface XsdResult {
  valid: boolean;
  output: string;
}

/** Validates XML text (or a fixture file) with xmllint --nonet against the pinned XSDs. */
export function validateXsd(input: { text: string; name: string } | { file: string }, opts: { withExtension?: boolean } = {}): XsdResult {
  let file: string;
  if ('file' in input) file = input.file;
  else {
    file = join(scratch(), input.name);
    writeFileSync(file, input.text);
  }
  const schema = opts.withExtension ? extensionWrapper() : ENTRY_XSD;
  const r = spawnSync('xmllint', ['--noout', '--nonet', '--schema', schema, file], {
    env: { ...process.env, XML_CATALOG_FILES: CATALOG },
    encoding: 'utf8',
  });
  return { valid: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
