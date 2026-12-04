import {
  JUNCTION_TYPE,
  elementType,
  getEdition,
  isEditionSupported,
  typeLabel,
  type DomainId,
  type Element,
  type Project,
  type Relationship,
} from '@enterarch/archimate-core';

/** Read-only lookups the viewer needs: occurrences, incident relationships and search. */

export interface ConceptEntry {
  id: string;
  kind: 'element' | 'relationship';
  name: string;
  typeId: string;
  typeLabel: string;
  /** Lower-cased "name type id" for matching. */
  haystack: string;
}

export interface ModelIndex {
  /** View ids (in project order) where a concept has an occurrence. */
  viewsByConcept: Map<string, string[]>;
  occurrenceCount: Map<string, Map<string, number>>;
  incoming: Map<string, Relationship[]>;
  outgoing: Map<string, Relationship[]>;
  entries: ConceptEntry[];
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

export function safeTypeLabel(project: Project, typeId: string): string {
  return isEditionSupported(project.edition) ? typeLabel(project.edition, typeId) : typeId;
}

export function elementName(project: Project, e: Element): string {
  return e.name.trim() ? e.name : `Unnamed ${safeTypeLabel(project, e.type)}`;
}

export function conceptName(project: Project, id: string): string {
  const e = project.elements[id];
  if (e) return elementName(project, e);
  const r = project.relationships[id];
  if (r) return r.name.trim() ? r.name : `${safeTypeLabel(project, r.type)} relationship`;
  return id;
}

/** Domain used for filtering and the matrix: Common Domain instances use their declared context. */
export function elementDomain(project: Project, e: Element): DomainId | undefined {
  if (e.type === JUNCTION_TYPE || !isEditionSupported(project.edition)) return undefined;
  const def = elementType(project.edition, e.type);
  if (!def) return undefined;
  return def.acceptsDomainContext && e.domainContext ? e.domainContext : def.domain;
}

export function domainName(project: Project, id: DomainId): string {
  if (!isEditionSupported(project.edition)) return id;
  return getEdition(project.edition).domains.find((d) => d.id === id)?.name ?? id;
}

export function buildIndex(project: Project): ModelIndex {
  const viewsByConcept = new Map<string, string[]>();
  const occurrenceCount = new Map<string, Map<string, number>>();
  for (const v of project.views) {
    const counts = new Map<string, number>();
    for (const n of v.nodes) counts.set(n.conceptId, (counts.get(n.conceptId) ?? 0) + 1);
    for (const c of v.connections) counts.set(c.relationshipId, (counts.get(c.relationshipId) ?? 0) + 1);
    for (const id of counts.keys()) push(viewsByConcept, id, v.id);
    occurrenceCount.set(v.id, counts);
  }
  const incoming = new Map<string, Relationship[]>();
  const outgoing = new Map<string, Relationship[]>();
  for (const r of Object.values(project.relationships)) {
    push(outgoing, r.source, r);
    push(incoming, r.target, r);
  }
  const entries: ConceptEntry[] = [];
  for (const e of Object.values(project.elements)) {
    const label = safeTypeLabel(project, e.type);
    entries.push({ id: e.id, kind: 'element', name: elementName(project, e), typeId: e.type, typeLabel: label, haystack: `${e.name} ${label} ${e.id}`.toLowerCase() });
  }
  for (const r of Object.values(project.relationships)) {
    const label = safeTypeLabel(project, r.type);
    entries.push({ id: r.id, kind: 'relationship', name: conceptName(project, r.id), typeId: r.type, typeLabel: label, haystack: `${r.name} ${label} ${r.id}`.toLowerCase() });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { viewsByConcept, occurrenceCount, incoming, outgoing, entries };
}

function rank(entry: ConceptEntry, q: string): number {
  const id = entry.id.toLowerCase();
  const name = entry.name.toLowerCase();
  if (id === q) return 0;
  if (name === q) return 1;
  if (name.startsWith(q)) return 2;
  if (id.startsWith(q)) return 3;
  if (name.includes(q)) return 4;
  if (entry.typeLabel.toLowerCase().includes(q)) return 5;
  return 6;
}

/** Match by name, type and ID; every whitespace-separated term must match. */
export function searchConcepts(index: ModelIndex, query: string, limit = 50): { hits: ConceptEntry[]; total: number } {
  const q = query.trim().toLowerCase();
  if (!q) return { hits: [], total: 0 };
  const terms = q.split(/\s+/);
  const matches = index.entries.filter((e) => terms.every((t) => e.haystack.includes(t)));
  matches.sort((a, b) => rank(a, q) - rank(b, q) || (a.kind === b.kind ? 0 : a.kind === 'element' ? -1 : 1));
  return { hits: matches.slice(0, limit), total: matches.length };
}
