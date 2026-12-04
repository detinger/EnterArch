import { legacy32TypeFor, type Element, type Legacy32MappingKind, type Project, type Property } from '@enterarch/archimate-core';
import { serializeExchangeXml } from './exchange.ts';
import type { ExchangeConnection, ExchangeElement, ExchangeModel, ExchangeNode, ExchangeProperty, ExchangePropertyDefinition, ExchangeRelationship, ExchangeView, ImportIssue, LangString } from './types.ts';
import { EXCHANGE_UNNAMED_ELEMENT_TYPES, isExchangeElementType, kebabToPascal } from './vocabulary.ts';

/**
 * Export of an ArchiMate 4 project as an Open Group exchange file with ArchiMate 3.2 content,
 * for tools that read 3.2 (Archi 5: File → Import → Model From Open Exchange File…).
 *
 * The file follows the pinned 3.1 exchange schemas (3.2 content uses the same schemas) and the
 * structure Archi's importer expects: an elements block, integer coordinates, and nodes and
 * connections that refer to existing elements, relationships and nodes. EnterArch has no 3.2 rule
 * set, so relationships are written as they are; Archi's validator lists any that 3.2 does not
 * allow.
 */

export interface Archimate3TypeMapping {
  elementId: string;
  name: string;
  /** ArchiMate 4 type id and, for Common Domain types, the domain context. */
  from: string;
  domainContext?: string;
  /** 3.2 xsi:type written to the file. */
  to: string;
  toName: string;
  kind: Legacy32MappingKind;
  note: string;
}

export interface Archimate3Export {
  /** Null when nothing can be exported (no elements); see issues. */
  xml: string | null;
  model: ExchangeModel | null;
  mappings: Archimate3TypeMapping[];
  summary: Record<Legacy32MappingKind, number> & { elements: number; relationships: number; views: number };
  /** Everything changed or left out on the way to 3.2, grouped by code. */
  issues: ImportIssue[];
}

/** Archi's importer treats a property with this definition identifier as the concept's specialization. */
export const SPECIALIZATION_PROPERTY_ID = 'specialization';

const NCNAME = /^[A-Za-z_][\w.-]*$/;
const MARGIN = 24;
const ACCESS_TYPE = { access: 'Access', read: 'Read', write: 'Write', readwrite: 'ReadWrite' } as const;

class Issues {
  private readonly byCode = new Map<string, ImportIssue>();
  private readonly seen = new Map<string, Set<string>>();
  add(code: string, severity: ImportIssue['severity'], id: string | null, message: (n: number) => string): void {
    let issue = this.byCode.get(code);
    if (!issue) {
      issue = { severity, code, message: '', ids: [] };
      this.byCode.set(code, issue);
      this.seen.set(code, new Set());
      (issue as ImportIssue & { render?: (n: number) => string }).render = message;
    }
    const seen = this.seen.get(code)!;
    if (id !== null && !seen.has(id)) {
      seen.add(id);
      issue.ids.push(id);
    }
  }
  list(): ImportIssue[] {
    const rank = { error: 0, warning: 1, info: 2 };
    return [...this.byCode.values()]
      .map((i) => {
        const { render, ...rest } = i as ImportIssue & { render: (n: number) => string };
        return { ...rest, message: render(Math.max(1, i.ids.length)) };
      })
      .sort((a, b) => rank[a.severity] - rank[b.severity]);
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Identifiers in the exchange format are xs:ID values: NCNames, unique in the whole file. */
class XmlIds {
  private readonly used = new Set<string>();
  constructor(private readonly issues: Issues) {}
  reserve(id: string): void {
    this.used.add(id);
  }
  take(original: string, prefix: string): string {
    let id = NCNAME.test(original) ? original : `${prefix}-${original.replace(/[^\w.-]/g, '_')}`;
    if (!NCNAME.test(id)) id = `${prefix}-${id}`;
    const base = id;
    for (let i = 2; this.used.has(id); i++) id = `${base}-${i}`;
    if (id !== original) this.issues.add('identifier-changed', 'info', original, (n) => `${plural(n, 'identifier was', 'identifiers were')} changed to valid, unique XML identifiers.`);
    this.used.add(id);
    return id;
  }
}

const text = (value: string): LangString[] => (value ? [{ value }] : []);

export function exportArchimate3(project: Project, opts: { now?: string; appVersion?: string } = {}): Archimate3Export {
  const issues = new Issues();
  const ids = new XmlIds(issues);
  ids.reserve(SPECIALIZATION_PROPERTY_ID);
  const summary: Archimate3Export['summary'] = { same: 0, split: 0, restored: 0, defaulted: 0, approximated: 0, elements: 0, relationships: 0, views: 0 };
  const mappings: Archimate3TypeMapping[] = [];

  // Property definitions are shared by name; the specialization one is fixed for Archi.
  const propertyDefs = new Map<string, ExchangePropertyDefinition>();
  const defFor = (name: string): string => {
    let def = propertyDefs.get(name);
    if (!def) {
      def = { identifier: ids.take(`prop-${propertyDefs.size + 1}`, 'prop'), names: [{ value: name }], type: 'string' };
      propertyDefs.set(name, def);
    }
    return def.identifier;
  };
  let usesSpecialization = false;
  const props = (ownerId: string, list: Property[], specialization?: string): ExchangeProperty[] => {
    const out: ExchangeProperty[] = [];
    if (specialization) {
      usesSpecialization = true;
      out.push({ definitionRef: SPECIALIZATION_PROPERTY_ID, values: [{ value: specialization }] });
    }
    for (const p of list) {
      if (p.unit) issues.add('units-in-name', 'info', ownerId, (n) => `Units were added to the property name (for example “Cost (EUR)”) on ${plural(n, 'item', 'items')}; the exchange format has no unit field.`);
      out.push({ definitionRef: defFor(p.unit ? `${p.key} (${p.unit})` : p.key), values: [{ value: p.value }] });
    }
    return out;
  };

  // ── Elements ──
  const elementIds = new Map<string, string>();
  const risky = new Set<string>();
  const elements: ExchangeElement[] = [];
  for (const el of Object.values(project.elements) as Element[]) {
    const m = legacy32TypeFor(el);
    const xsiType = m ? kebabToPascal(m.id) : null;
    if (!m || !xsiType || !isExchangeElementType(xsiType)) {
      issues.add('element-not-exported', 'warning', el.id, (n) => `${plural(n, 'element has a type', 'elements have types')} with no ArchiMate 3.2 equivalent and ${n === 1 ? 'was' : 'were'} left out, with ${n === 1 ? 'its' : 'their'} relationships and shapes.`);
      continue;
    }
    const id = ids.take(el.id, 'id');
    elementIds.set(el.id, id);
    summary[m.kind] += 1;
    if (m.kind === 'defaulted' || m.kind === 'approximated') risky.add(el.id);
    mappings.push({ elementId: el.id, name: el.name, from: el.type, domainContext: el.domainContext, to: xsiType, toName: m.name, kind: m.kind, note: m.note });
    if (m.kind === 'defaulted') issues.add('context-defaulted', 'warning', el.id, (n) => `${plural(n, 'element has', 'elements have')} no business, application or technology domain context and ${n === 1 ? 'was' : 'were'} written as the business type. Set the domain context in the Inspector to choose another layer.`);
    if (m.kind === 'approximated') issues.add('type-approximated', 'warning', el.id, (n) => `${plural(n, 'element has', 'elements have')} no exact ArchiMate 3.2 type and ${n === 1 ? 'was' : 'were'} written as the nearest one (for example an application Role as Business Role).`);
    elements.push({
      identifier: id,
      type: xsiType,
      names: el.name || !EXCHANGE_UNNAMED_ELEMENT_TYPES.includes(xsiType) ? [{ value: el.name }] : [],
      documentation: text(el.documentation),
      properties: props(el.id, el.properties, m.usesSpecialization ? undefined : el.specialization),
    });
  }
  summary.elements = elements.length;
  if (elements.length === 0) {
    issues.add('no-elements', 'error', null, () => 'The project has no elements to export. Archi refuses exchange files without elements.');
    return { xml: null, model: null, mappings, summary, issues: issues.list() };
  }

  // ── Relationships (ends may be relationships; resolve in two passes) ──
  const relIds = new Map<string, string>();
  const rels = Object.values(project.relationships);
  for (const r of rels) relIds.set(r.id, ids.take(r.id, 'id'));
  const conceptId = (id: string) => elementIds.get(id) ?? relIds.get(id);
  const relationships: ExchangeRelationship[] = [];
  let changed = true;
  const dropped = new Set<string>();
  // A relationship whose end was left out is left out too, transitively.
  while (changed) {
    changed = false;
    for (const r of rels) {
      if (dropped.has(r.id)) continue;
      const missing = (end: string) => !elementIds.has(end) && (!relIds.has(end) || dropped.has(end));
      if (missing(r.source) || missing(r.target)) {
        dropped.add(r.id);
        changed = true;
      }
    }
  }
  for (const r of rels) {
    if (dropped.has(r.id)) {
      relIds.delete(r.id);
      issues.add('relationship-not-exported', 'warning', r.id, (n) => `${plural(n, 'relationship was', 'relationships were')} left out because an end was left out.`);
      continue;
    }
    const rel: ExchangeRelationship = {
      identifier: relIds.get(r.id)!,
      type: kebabToPascal(r.type),
      source: conceptId(r.source)!,
      target: conceptId(r.target)!,
      names: text(r.name),
      documentation: text(r.documentation),
      properties: props(r.id, r.properties),
    };
    if (r.type === 'access') rel.accessType = ACCESS_TYPE[r.accessMode ?? 'access'];
    if (r.type === 'influence' && r.influenceStrength) rel.modifier = r.influenceStrength;
    if (r.type === 'association' && r.directed) rel.isDirected = true;
    if (r.sourceMultiplicity || r.targetMultiplicity) {
      issues.add('multiplicity-not-exported', 'info', r.id, (n) => `Multiplicities on ${plural(n, 'relationship were', 'relationships were')} not written; the exchange format has no field for them.`);
    }
    if (risky.has(r.source) || risky.has(r.target)) {
      issues.add('relationship-check', 'warning', r.id, (n) => `${plural(n, 'relationship connects', 'relationships connect')} an element whose 3.2 type was defaulted or approximated. Check ${n === 1 ? 'it' : 'them'} with Archi's validator after import.`);
    }
    relationships.push(rel);
  }
  summary.relationships = relationships.length;

  // ── Views ──
  const views: ExchangeView[] = [];
  for (const v of project.views) {
    const nodeIds = new Map<string, string>();
    const kept = v.nodes.filter((n) => elementIds.has(n.conceptId));
    if (kept.length < v.nodes.length) issues.add('shapes-not-exported', 'warning', v.id, (n) => `Shapes of elements that were left out were removed from ${plural(n, 'view', 'views')}.`);
    const points = [...kept.map((n) => ({ x: n.x, y: n.y })), ...v.connections.flatMap((c) => c.bendpoints)];
    const minX = Math.min(MARGIN, ...points.map((p) => p.x));
    const minY = Math.min(MARGIN, ...points.map((p) => p.y));
    const dx = minX < MARGIN ? MARGIN - minX : 0;
    const dy = minY < MARGIN ? MARGIN - minY : 0;
    if (dx || dy) issues.add('view-shifted', 'info', v.id, (n) => `${plural(n, 'view was', 'views were')} shifted so that every shape has positive coordinates, as the exchange format requires.`);
    const nodes: ExchangeNode[] = kept.map((n) => {
      const id = ids.take(n.id, 'node');
      nodeIds.set(n.id, id);
      return {
        identifier: id,
        type: 'Element',
        elementRef: elementIds.get(n.conceptId)!,
        x: Math.round(n.x + dx),
        y: Math.round(n.y + dy),
        w: Math.max(1, Math.round(n.w)),
        h: Math.max(1, Math.round(n.h)),
        labels: [],
        nodes: [],
      };
    });
    const connections: ExchangeConnection[] = [];
    for (const c of v.connections) {
      const rel = relIds.get(c.relationshipId);
      const source = nodeIds.get(c.sourceNodeId);
      const target = nodeIds.get(c.targetNodeId);
      if (!rel || !source || !target) {
        issues.add('connections-not-exported', 'warning', v.id, (n) => `Connections whose relationship or end shape was left out were removed from ${plural(n, 'view', 'views')}.`);
        continue;
      }
      connections.push({
        identifier: ids.take(c.id, 'conn'),
        type: 'Relationship',
        relationshipRef: rel,
        source,
        target,
        bendpoints: c.bendpoints.map((b) => ({ x: Math.round(b.x + dx), y: Math.round(b.y + dy) })),
      });
    }
    if (v.viewpoint) issues.add('viewpoint-not-exported', 'info', v.id, (n) => `EnterArch viewpoints of ${plural(n, 'view were', 'views were')} not written; 3.2 viewpoints differ.`);
    views.push({ identifier: ids.take(v.id, 'view'), type: 'Diagram', names: [{ value: v.name || 'Untitled view' }], documentation: text(v.documentation), properties: [], nodes, connections });
  }
  summary.views = views.length;

  if (project.generatedViews.length) issues.add('generated-views-not-exported', 'info', null, () => `${plural(project.generatedViews.length, 'generated view definition was', 'generated view definitions were')} not written; they are EnterArch queries, not diagrams.`);
  if (project.scenarios.length) issues.add('scenarios-not-exported', 'info', null, () => `${plural(project.scenarios.length, 'simulation scenario was', 'simulation scenarios were')} not written; scenarios are EnterArch-only.`);
  if (Object.values(project.elements).some((e) => e.domainContext)) issues.add('context-in-type', 'info', null, () => 'Domain contexts are expressed through the 3.2 layer types (for example Process with the application context becomes Application Process).');
  issues.add('rules-not-checked', 'info', null, () => 'EnterArch has no ArchiMate 3.2 rule set, so relationships are written as they are. Archi imports them without checking; run its validator to list any that 3.2 does not allow.');

  const modelProps: ExchangeProperty[] = [
    { definitionRef: defFor('Exported from'), values: [{ value: `EnterArch${opts.appVersion ? ` ${opts.appVersion}` : ''}: ArchiMate 4 project (provisional inventory), revision ${project.revision}` }] },
  ];
  if (opts.now) modelProps.push({ definitionRef: defFor('Exported at'), values: [{ value: opts.now }] });

  const propertyDefinitions = [...propertyDefs.values()];
  if (usesSpecialization) propertyDefinitions.unshift({ identifier: SPECIALIZATION_PROPERTY_ID, names: [{ value: 'Specialization' }], type: 'string' });

  const model: ExchangeModel = {
    identifier: ids.take(project.id, 'model'),
    version: String(project.revision),
    names: [{ value: project.name }],
    documentation: text(project.description),
    properties: modelProps,
    propertyDefinitions,
    elements,
    relationships,
    organizations: [],
    views,
    preserved: [],
  };
  return { xml: withImportNote(serializeExchangeXml(model)), model, mappings, summary, issues: issues.list() };
}

/**
 * How to open the file, as a comment after the XML declaration. Archi's exchange importer is
 * File → Import → Model From Open Exchange File… (Archi 5.12 menu text). File → Open and
 * Import → Another Model Into Selected Model… load only Archi's own format and fail on this
 * file with "Package with uri … not found".
 */
export const ARCHI_IMPORT_NOTE =
  'ArchiMate 3.2 model in the Open Group exchange format, written by EnterArch. ' +
  'In Archi use File > Import > Model From Open Exchange File... ' +
  'File > Open and Import > Another Model Into Selected Model... read only Archi\'s own .archimate files and fail with "Package with uri ... not found".';

function withImportNote(xml: string): string {
  const end = xml.indexOf('?>') + 2;
  return `${xml.slice(0, end)}\n<!-- ${ARCHI_IMPORT_NOTE} -->${xml.slice(end)}`;
}
