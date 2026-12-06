/**
 * HEXarch was called EnterArch until December 2026. This module moves data saved under that
 * name to the HEXarch names, once, as it is read: the browser database, Studio's settings,
 * backup files, and the identifiers and generated texts inside projects and simulation runs.
 * It is the only place that spells the former name; user-written text is never changed.
 */

/** The former product name, as it appears in engine-written texts. */
export const FORMER_NAME = 'EnterArch';
const PRODUCT_NAME = 'HEXarch';

/** IndexedDB database used under the former name; copied into the current one and deleted. */
export const LEGACY_DB_NAME = 'enterarch';
/** Backup format written under the former name; same layout as the current one. */
export const LEGACY_BACKUP_FORMAT = 'enterarch-backup';

export const LEGACY_SETTINGS_PREFIX = 'enterarch.';
const SETTINGS_PREFIX = 'hexarch.';

/** Identifiers stored in projects and run records: traversal policies and engine versions. */
export const RENAMED_IDS: ReadonlyMap<string, string> = new Map([
  ['enterarch-impact-v1', 'hexarch-impact-v1'],
  ['enterarch-structural-v1', 'hexarch-structural-v1'],
  ['enterarch-impact-engine/0.1.0', 'hexarch-impact-engine/0.1.0'],
  ['enterarch-risk-engine/0.1.0', 'hexarch-risk-engine/0.1.0'],
  ['enterarch-capacity-engine/0.1.0', 'hexarch-capacity-engine/0.1.0'],
  ['enterarch-behaviour-engine/0.1.0', 'hexarch-behaviour-engine/0.1.0'],
  ['enterarch-migration-engine/0.1.0', 'hexarch-migration-engine/0.1.0'],
]);

/** Prefix of the viewpoint Studio gives views created from a generated view. */
export const LEGACY_VIEWPOINT_PREFIX = 'enterarch:';
const VIEWPOINT_PREFIX = 'hexarch:';
/** Opening of the documentation Studio gives those views. */
export const LEGACY_GENERATED_DOC = `Created from the ${FORMER_NAME} generated view`;
const GENERATED_DOC = `Created from the ${PRODUCT_NAME} generated view`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every string that is exactly a former identifier, anywhere in a JSON value, renamed. */
function renameIds(value: unknown): unknown {
  if (typeof value === 'string') return RENAMED_IDS.get(value) ?? value;
  if (Array.isArray(value)) return value.map(renameIds);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renameIds(v)]));
  return value;
}

/** A stored project (head or revision snapshot) under the current names. */
export function migrateLegacyProject(project: unknown): unknown {
  const p = renameIds(project);
  if (!isRecord(p) || !Array.isArray(p.views)) return p;
  return {
    ...p,
    views: p.views.map((v) => {
      if (!isRecord(v)) return v;
      const out = { ...v };
      if (typeof v.viewpoint === 'string' && v.viewpoint.startsWith(LEGACY_VIEWPOINT_PREFIX)) out.viewpoint = VIEWPOINT_PREFIX + v.viewpoint.slice(LEGACY_VIEWPOINT_PREFIX.length);
      if (typeof v.documentation === 'string' && v.documentation.startsWith(LEGACY_GENERATED_DOC)) out.documentation = GENERATED_DOC + v.documentation.slice(LEGACY_GENERATED_DOC.length);
      return out;
    }),
  };
}

/** A stored simulation run record under the current names. */
export function migrateLegacyRun<T>(run: T): T {
  const r = renameIds(run);
  if (!isRecord(r) || !Array.isArray(r.conventions)) return r as T;
  // Engine-written conventions name the product (e.g. a policy name, "Impact (… convention v1)").
  return { ...r, conventions: r.conventions.map((c) => (typeof c === 'string' ? c.replaceAll(FORMER_NAME, PRODUCT_NAME) : c)) } as T;
}

/** Move Studio settings saved as `enterarch.*` to `hexarch.*`; a setting already saved under the new name wins. */
export function migrateLegacySettings(storage: Storage | undefined): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith(LEGACY_SETTINGS_PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const next = SETTINGS_PREFIX + k.slice(LEGACY_SETTINGS_PREFIX.length);
      const value = storage.getItem(k);
      if (storage.getItem(next) === null && value !== null) storage.setItem(next, value);
      storage.removeItem(k);
    }
  } catch {
    /* storage unavailable: nothing to move */
  }
}
