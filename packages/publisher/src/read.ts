import { ProjectSchema } from '@enterarch/archimate-core';
import { BUNDLE_SCHEMA_VERSION, type LicenseNotice, type PublishBundle } from './types.ts';

export type { LicenseNotice, PublishBundle } from './types.ts';

/**
 * Viewer-side reader. Imported by apps/viewer through `@enterarch/publisher/read` so the
 * viewer bundle carries neither the validator nor the literal template placeholders
 * (a second literal placeholder in the inlined script would make assembly ambiguous).
 */

export const BUNDLE_ELEMENT_ID = 'enterarch-bundle';
export const NOTICES_ELEMENT_ID = 'enterarch-notices';

/** Matches any unreplaced `__ENTERARCH_*__` placeholder without spelling one out. */
const UNREPLACED = /^__ENTERARCH_[A-Z]+__$/;

export class BundleReadError extends Error {
  readonly placeholder: boolean;
  constructor(message: string, placeholder = false) {
    super(message);
    this.name = 'BundleReadError';
    this.placeholder = placeholder;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse and check the embedded bundle. Throws BundleReadError with a reader-facing message. */
export function readBundleFromDocument(doc: Document): PublishBundle {
  const el = doc.getElementById(BUNDLE_ELEMENT_ID);
  if (!el) throw new BundleReadError(`This page has no embedded EnterArch model (#${BUNDLE_ELEMENT_ID} is missing).`);
  const text = (el.textContent ?? '').trim();
  if (!text || UNREPLACED.test(text)) {
    throw new BundleReadError('This is the empty viewer template: no model has been published into it yet.', true);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new BundleReadError(`The embedded model data is damaged and cannot be read (${err instanceof Error ? err.message : String(err)}).`);
  }
  if (!isRecord(raw)) throw new BundleReadError('The embedded model data is not an EnterArch publish bundle.');
  if (raw.bundleSchemaVersion !== BUNDLE_SCHEMA_VERSION) {
    throw new BundleReadError(`Unsupported bundle schema version ${String(raw.bundleSchemaVersion)}; this viewer reads version ${BUNDLE_SCHEMA_VERSION}.`);
  }
  for (const key of ['generator', 'snapshot', 'prerelease', 'includes'] as const) {
    if (!isRecord(raw[key])) throw new BundleReadError(`The embedded bundle is incomplete (missing ${key}).`);
  }
  if (!Array.isArray(raw.redactions) || !Array.isArray(raw.runs)) {
    throw new BundleReadError('The embedded bundle is incomplete (missing redactions or runs).');
  }
  const project = ProjectSchema.safeParse(raw.project);
  if (!project.success) {
    const first = project.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new BundleReadError(`The embedded model does not match the project schema: ${first.join('; ')}.`);
  }
  return { ...(raw as unknown as PublishBundle), project: project.data };
}

/** Third-party notices embedded at build time; empty when absent (e.g. in development). */
export function readNoticesFromDocument(doc: Document): LicenseNotice[] {
  const el = doc.getElementById(NOTICES_ELEMENT_ID);
  if (!el) return [];
  try {
    const raw: unknown = JSON.parse(el.textContent ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(isRecord)
      .map((n) => ({ name: String(n.name ?? ''), version: String(n.version ?? ''), license: String(n.license ?? ''), text: String(n.text ?? '') }));
  } catch {
    return [];
  }
}
