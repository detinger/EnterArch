import {
  ASPECT_LABELS,
  elementType,
  getEdition,
  typeLabel,
  type EditionId,
  type ElementTypeDef,
  type RelationshipTypeId,
} from '@enterarch/archimate-core';
import { connectFromOptions, connectToOptions } from './engine.ts';
import { RELATIONSHIP_ORDER } from './patterns.ts';

/**
 * Modelling assistant. Candidates are filtered semantically first (rule engine), then
 * ranked deterministically by context relevance (PLAN.md 2.3). Every guidance mode uses
 * the same candidates; modes only change how much is shown.
 */

export interface PaletteHit {
  type: ElementTypeDef;
  score: number;
  matched: 'name' | 'alias' | 'meaning' | 'domain' | 'aspect' | 'all';
}

export function searchPalette(edition: EditionId, query: string): PaletteHit[] {
  const ed = getEdition(edition);
  const q = query.trim().toLowerCase();
  if (!q) return ed.elementTypes.map((type) => ({ type, score: 0, matched: 'all' as const }));
  const domainName = (id: string) => ed.domains.find((d) => d.id === id)?.name.toLowerCase() ?? id;
  const hits: PaletteHit[] = [];
  for (const type of ed.elementTypes) {
    const name = type.name.toLowerCase();
    let score = 0;
    let matched: PaletteHit['matched'] = 'name';
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 80;
    else if (name.split(/\s+/).some((w) => w.startsWith(q))) score = 70;
    else if (name.includes(q)) score = 60;
    else if (type.aliases.some((a) => a === q)) [score, matched] = [55, 'alias'];
    else if (type.aliases.some((a) => a.includes(q))) [score, matched] = [45, 'alias'];
    else if (domainName(type.domain).includes(q)) [score, matched] = [30, 'domain'];
    else if (ASPECT_LABELS[type.aspect].toLowerCase().includes(q)) [score, matched] = [25, 'aspect'];
    else if (type.meaning.toLowerCase().includes(q)) [score, matched] = [20, 'meaning'];
    if (score > 0) hits.push({ type, score, matched });
  }
  return hits.sort((a, b) => b.score - a.score || a.type.name.localeCompare(b.type.name));
}

/** Relationship preference by source aspect, used only for ranking (EnterArch heuristic). */
const PREFERENCE: Record<string, RelationshipTypeId[]> = {
  'active-structure': ['assignment', 'serving', 'composition', 'realization', 'access'],
  behavior: ['realization', 'triggering', 'serving', 'flow', 'access'],
  'passive-structure': ['realization', 'composition', 'aggregation'],
  motivation: ['influence', 'realization'],
  structure: ['assignment', 'realization'],
  composite: ['aggregation', 'composition'],
};

export interface Suggestion {
  relationship: RelationshipTypeId;
  typeId: string;
  direction: 'from' | 'to';
  basis: 'direct' | 'derived-eligible';
  label: string;
}

function rankKey(edition: EditionId, anchor: ElementTypeDef, relationship: RelationshipTypeId, otherType: string, basis: string) {
  const pref = PREFERENCE[anchor.aspect] ?? [];
  const p = pref.indexOf(relationship);
  const other = elementType(edition, otherType);
  return [
    basis === 'direct' ? 0 : 1,
    p === -1 ? pref.length + RELATIONSHIP_ORDER.indexOf(relationship) : p,
    other?.domain === anchor.domain || other?.domain === 'common' ? 0 : 1,
    otherType === anchor.id ? 1 : 0,
    typeLabel(edition, otherType),
  ] as const;
}

function compareKeys(a: readonly (string | number)[], b: readonly (string | number)[]): number {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/** Ranked, deterministic next steps from (direction 'from') or into ('to') an element type. */
export function suggestions(edition: EditionId, anchorType: string, direction: 'from' | 'to', limit = 12): Suggestion[] {
  const anchor = elementType(edition, anchorType);
  if (!anchor) return [];
  const options = direction === 'from' ? connectFromOptions(edition, anchorType) : connectToOptions(edition, anchorType);
  const flat = options.flatMap((o) =>
    o.types.map((t) => ({ relationship: o.relationship, typeId: t.typeId, basis: t.basis })),
  );
  flat.sort((a, b) =>
    compareKeys(rankKey(edition, anchor, a.relationship, a.typeId, a.basis), rankKey(edition, anchor, b.relationship, b.typeId, b.basis)),
  );
  return flat.slice(0, limit).map((s) => ({
    ...s,
    direction,
    label:
      direction === 'from'
        ? `${typeLabel(edition, s.relationship)} → ${typeLabel(edition, s.typeId)}`
        : `${typeLabel(edition, s.typeId)} → ${typeLabel(edition, s.relationship)}`,
  }));
}
