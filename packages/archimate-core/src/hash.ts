/**
 * Canonical JSON (sorted keys, no whitespace) and SHA-256 hashing for snapshot
 * identity. Run provenance and publish bundles record this hash (PLAN.md 2.6).
 */

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortValue(v);
    }
    return out;
  }
  return value;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Hash of the semantic snapshot: elements, relationships and views. Excludes timestamps and workspace state. */
export async function snapshotHash(project: {
  edition: string;
  elements: unknown;
  relationships: unknown;
  views: unknown;
}): Promise<string> {
  return sha256Hex(
    canonicalJson({
      edition: project.edition,
      elements: project.elements,
      relationships: project.relationships,
      views: project.views,
    }),
  );
}
