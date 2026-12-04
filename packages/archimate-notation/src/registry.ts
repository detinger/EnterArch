import type { DomainId, RelationshipTypeId, ReviewStatus, SourceRef } from '@enterarch/archimate-core';
import type { GlyphId } from './glyphs.ts';

/**
 * Notation registry: one record per edition/type/variant (STYLE.md 8). Every record
 * in this pre-release build is UNRESOLVED: geometry is an implementer placeholder in
 * the style of C226 conventions, awaiting human review against authorized C260 figures.
 */

/** Single source: the project contract in @enterarch/archimate-core records this revision. */
export { NOTATION_REVISION } from '@enterarch/archimate-core';

export type OutlineKind =
  /** Square-cornered rectangle (structure elements). */
  | 'rect'
  /** Rounded rectangle (behaviour elements). */
  | 'rounded'
  /** Rectangle with cut corners (motivation elements). */
  | 'chamfered'
  /** Rectangle with a header band (business/data objects). */
  | 'object'
  /** Rectangle with a header tab (product). */
  | 'product'
  /** Wavy-bottom rectangle (deliverable). */
  | 'deliverable'
  /** Dashed outline with a name tab (grouping). */
  | 'grouping'
  /** Circle; filled for And, hollow for Or (junction). */
  | 'junction';

export type FillRole =
  | 'strategy' | 'business' | 'application' | 'technology' | 'physical' | 'motivation'
  | 'implementation' | 'migration' | 'common' | 'location' | 'grouping' | 'junction';

export interface ElementNotation {
  typeId: string;
  outline: OutlineKind;
  glyph: GlyphId;
  fillRole: FillRole;
  variants: ('box' | 'icon')[];
  status: ReviewStatus;
  sources: SourceRef[];
  /** Which attributes the source requires vs. which are EnterArch choices. */
  attributeBasis: { outline: 'source' | 'unresolved'; glyph: 'source' | 'unresolved'; fill: 'application-choice' };
  note: string;
}

const PLACEHOLDER: SourceRef = {
  kind: 'enterarch',
  title: 'EnterArch placeholder geometry in the style of C226 notation',
  note: 'Not traced from authorized figures. C260 figure locator pending (Phase 0).',
};

const COMMON_NOTE: SourceRef = {
  kind: 'publisher-summary',
  title: 'C260 public change list mentions new Common Domain symbols',
  url: 'https://publications.opengroup.org/c260',
  note: 'Symbol shapes are not described publicly; the C226-style placeholder may differ from C260.',
};

const rec = (typeId: string, outline: OutlineKind, glyph: GlyphId, fillRole: FillRole, extra: Partial<ElementNotation> = {}): ElementNotation => ({
  typeId,
  outline,
  glyph,
  fillRole,
  variants: ['box', 'icon'],
  status: 'unresolved',
  sources: [PLACEHOLDER],
  attributeBasis: { outline: 'unresolved', glyph: 'unresolved', fill: 'application-choice' },
  note: 'Placeholder pending review against C260 notation figures.',
  ...extra,
});

const common = (typeId: string, outline: OutlineKind, glyph: GlyphId) =>
  rec(typeId, outline, glyph, 'common', {
    sources: [PLACEHOLDER, COMMON_NOTE],
    note: 'C260 introduces Common Domain symbols that are not publicly described; this C226-style placeholder may be wrong.',
  });

export const ELEMENT_NOTATION_4: Record<string, ElementNotation> = Object.fromEntries(
  [
    common('role', 'rect', 'role'),
    common('collaboration', 'rect', 'collaboration'),
    common('process', 'rounded', 'process'),
    common('function', 'rounded', 'function'),
    common('event', 'rounded', 'event'),
    common('service', 'rounded', 'service'),
    common('path', 'rect', 'path'),
    rec('grouping', 'grouping', 'none', 'grouping', { variants: ['box'] }),
    rec('location', 'rect', 'location', 'location'),
    rec('resource', 'rect', 'resource', 'strategy'),
    rec('capability', 'rounded', 'capability', 'strategy'),
    rec('value-stream', 'rounded', 'value-stream', 'strategy'),
    rec('course-of-action', 'rounded', 'course-of-action', 'strategy'),
    rec('business-actor', 'rect', 'actor', 'business'),
    rec('business-interface', 'rect', 'interface', 'business'),
    rec('business-object', 'object', 'none', 'business', { variants: ['box'] }),
    rec('product', 'product', 'none', 'business', { variants: ['box'] }),
    rec('application-component', 'rect', 'component', 'application'),
    rec('application-interface', 'rect', 'interface', 'application'),
    rec('data-object', 'object', 'none', 'application', { variants: ['box'] }),
    rec('node', 'rect', 'node', 'technology'),
    rec('device', 'rect', 'device', 'technology'),
    rec('system-software', 'rect', 'system-software', 'technology'),
    rec('technology-interface', 'rect', 'interface', 'technology'),
    rec('communication-network', 'rect', 'network', 'technology'),
    rec('artifact', 'rect', 'artifact', 'technology'),
    rec('equipment', 'rect', 'equipment', 'physical'),
    rec('facility', 'rect', 'facility', 'physical'),
    rec('distribution-network', 'rect', 'distribution-network', 'physical'),
    rec('material', 'rect', 'material', 'physical'),
    rec('stakeholder', 'chamfered', 'stakeholder', 'motivation'),
    rec('driver', 'chamfered', 'driver', 'motivation'),
    rec('assessment', 'chamfered', 'assessment', 'motivation'),
    rec('goal', 'chamfered', 'goal', 'motivation'),
    rec('outcome', 'chamfered', 'outcome', 'motivation'),
    rec('principle', 'chamfered', 'principle', 'motivation'),
    rec('requirement', 'chamfered', 'requirement', 'motivation'),
    rec('meaning', 'chamfered', 'meaning', 'motivation'),
    rec('value', 'chamfered', 'value', 'motivation'),
    rec('work-package', 'rounded', 'work-package', 'implementation'),
    rec('deliverable', 'deliverable', 'none', 'implementation', { variants: ['box'] }),
    rec('plateau', 'rect', 'plateau', 'migration'),
    rec('junction', 'junction', 'none', 'junction', { variants: ['box'] }),
  ].map((r) => [r.typeId, r]),
);

export type EndKind = 'none' | 'diamond-filled' | 'diamond-open' | 'dot' | 'arrow-filled' | 'arrow-open' | 'arrow-small-open' | 'triangle-open' | 'half-arrow';

export interface RelationshipNotation {
  typeId: RelationshipTypeId;
  /** SVG dash array, or undefined for solid. */
  dash?: string;
  sourceEnd: EndKind;
  targetEnd: EndKind;
  status: ReviewStatus;
  sources: SourceRef[];
  note: string;
}

const line = (typeId: RelationshipTypeId, dash: string | undefined, sourceEnd: EndKind, targetEnd: EndKind): RelationshipNotation => ({
  typeId,
  dash,
  sourceEnd,
  targetEnd,
  status: 'unresolved',
  sources: [PLACEHOLDER],
  note: 'Line pattern and end shapes follow C226 conventions; dash ratios and marker proportions are placeholders.',
});

export const RELATIONSHIP_NOTATION_4: Record<RelationshipTypeId, RelationshipNotation> = {
  composition: line('composition', undefined, 'diamond-filled', 'none'),
  aggregation: line('aggregation', undefined, 'diamond-open', 'none'),
  assignment: line('assignment', undefined, 'dot', 'arrow-filled'),
  realization: line('realization', '6 4', 'none', 'triangle-open'),
  serving: line('serving', undefined, 'none', 'arrow-open'),
  access: line('access', '2 3', 'none', 'arrow-small-open'),
  influence: line('influence', '6 4', 'none', 'arrow-open'),
  triggering: line('triggering', undefined, 'none', 'arrow-filled'),
  flow: line('flow', '9 4', 'none', 'arrow-filled'),
  specialization: line('specialization', undefined, 'none', 'triangle-open'),
  association: line('association', undefined, 'none', 'none'),
};

/** End markers for a relationship instance, honouring access mode and directed association. */
export function relationshipEnds(
  typeId: RelationshipTypeId,
  opts: { accessMode?: 'access' | 'read' | 'write' | 'readwrite'; directed?: boolean },
): { sourceEnd: EndKind; targetEnd: EndKind; dash?: string } {
  const base = RELATIONSHIP_NOTATION_4[typeId];
  if (typeId === 'access') {
    const mode = opts.accessMode ?? 'access';
    return {
      dash: base.dash,
      sourceEnd: mode === 'read' || mode === 'readwrite' ? 'arrow-small-open' : 'none',
      targetEnd: mode === 'write' || mode === 'readwrite' ? 'arrow-small-open' : 'none',
    };
  }
  if (typeId === 'association') {
    return { dash: base.dash, sourceEnd: 'none', targetEnd: opts.directed ? 'half-arrow' : 'none' };
  }
  return { dash: base.dash, sourceEnd: base.sourceEnd, targetEnd: base.targetEnd };
}

/**
 * Diagram colour roles. Fills are an EnterArch application choice following common
 * ArchiMate practice; colour is not treated as a normative notation attribute here.
 * Dark theme keeps element fills (no inversion) on a dark neutral surface.
 */
export interface NotationTheme {
  id: 'light' | 'dark' | 'print';
  surface: string;
  line: string;
  lineText: string;
  elementStroke: string;
  elementText: string;
  fills: Record<FillRole, string>;
}

const FILLS: Record<FillRole, string> = {
  strategy: '#f5deaa',
  business: '#ffffb5',
  application: '#b5ffff',
  technology: '#c9e7b7',
  physical: '#c9e7b7',
  motivation: '#ccccff',
  implementation: '#ffe0e0',
  migration: '#e0ffe0',
  common: '#eef0f3',
  location: '#fbb875',
  grouping: 'none',
  junction: '#1f2933',
};

export const NOTATION_THEMES: Record<NotationTheme['id'], NotationTheme> = {
  light: { id: 'light', surface: '#ffffff', line: '#2f3a47', lineText: '#17202c', elementStroke: '#3d4a5a', elementText: '#17202c', fills: FILLS },
  dark: { id: 'dark', surface: '#141a22', line: '#c9d2dd', lineText: '#e6ebf1', elementStroke: '#2b3645', elementText: '#17202c', fills: { ...FILLS, junction: '#c9d2dd' } },
  print: {
    id: 'print',
    surface: '#ffffff',
    line: '#000000',
    lineText: '#000000',
    elementStroke: '#000000',
    elementText: '#000000',
    fills: Object.fromEntries(Object.keys(FILLS).map((k) => [k, k === 'grouping' ? 'none' : k === 'junction' ? '#000000' : '#ffffff'])) as Record<FillRole, string>,
  },
};

/** Fill role for an instance: Common Domain types adopt their declared domain context. */
export function fillRoleFor(typeId: string, domainContext?: DomainId): FillRole {
  const rec = ELEMENT_NOTATION_4[typeId];
  if (!rec) return 'common';
  if (rec.fillRole === 'common' && domainContext) {
    const map: Partial<Record<DomainId, FillRole>> = {
      business: 'business',
      application: 'application',
      technology: 'technology',
      strategy: 'strategy',
      motivation: 'motivation',
      'implementation-migration': 'implementation',
    };
    return map[domainContext] ?? 'common';
  }
  return rec.fillRole;
}
