import {
  JUNCTION_TYPE,
  elementType,
  isEditionSupported,
  typeLabel,
  type Project,
  type Relationship,
  type RelationshipTypeId,
} from '@enterarch/archimate-core';
import { RULES_PACKAGE, checkRelationship, explainExclusion } from './engine.ts';

/**
 * Project validator. Severities follow PLAN.md 2.3: Error, Warning, Recommendation, Info.
 * Every diagnostic names the affected ids, the rule or check that produced it, and a
 * concrete repair when one is available. Publishing and edit commits require zero Errors.
 */

export type Severity = 'error' | 'warning' | 'recommendation' | 'info';

export type Repair =
  | { kind: 'change-relationship-type'; label: string; relationshipId: string; to: RelationshipTypeId }
  | { kind: 'reverse-relationship'; label: string; relationshipId: string }
  | { kind: 'delete-concepts'; label: string; conceptIds: string[] }
  | { kind: 'remove-occurrences'; label: string; viewId: string; occurrenceIds: string[] };

export interface Diagnostic {
  /** Stable id: code + sorted affected ids. */
  id: string;
  severity: Severity;
  code: string;
  title: string;
  message: string;
  affected: string[];
  viewId?: string;
  ruleId?: string;
  repairs: Repair[];
}

export const SEVERITY_ORDER: Severity[] = ['error', 'warning', 'recommendation', 'info'];

const diag = (d: Omit<Diagnostic, 'id' | 'repairs'> & { repairs?: Repair[] }): Diagnostic => ({
  ...d,
  id: `${d.code}:${[...d.affected].sort().join(',')}${d.viewId ? `@${d.viewId}` : ''}`,
  repairs: d.repairs ?? [],
});

function label(project: Project, id: string): string {
  const e = project.elements[id];
  if (e) return e.name ? `“${e.name}”` : `unnamed ${typeLabel(project.edition, e.type)}`;
  const r = project.relationships[id];
  if (r) return `${typeLabel(project.edition, r.type)} relationship${r.name ? ` “${r.name}”` : ''}`;
  return `missing concept ${id}`;
}

export function validateProject(project: Project): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (!isEditionSupported(project.edition)) {
    out.push(diag({
      severity: 'error',
      code: 'E-EDITION-001',
      title: 'Unsupported edition',
      message: `Edition ${project.edition} cannot be validated in this build.`,
      affected: [project.id],
    }));
    return out;
  }
  const edition = project.edition;

  // Identity: element and relationship ids must not collide.
  for (const id of Object.keys(project.elements)) {
    if (project.relationships[id]) {
      out.push(diag({ severity: 'error', code: 'E-ID-001', title: 'Duplicate concept id', message: `Id ${id} is used by both an element and a relationship.`, affected: [id] }));
    }
  }

  // Element types.
  for (const e of Object.values(project.elements)) {
    if (e.type !== JUNCTION_TYPE && !elementType(edition, e.type)) {
      out.push(diag({
        severity: 'error',
        code: 'E-TYPE-001',
        title: 'Unknown element type',
        message: `${label(project, e.id)} has type “${e.type}”, which is not in the ${edition} inventory. It is kept for repair.`,
        affected: [e.id],
        repairs: [{ kind: 'delete-concepts', label: 'Delete from model', conceptIds: [e.id] }],
      }));
    }
    if (e.domainContext && e.type !== JUNCTION_TYPE && !elementType(edition, e.type)?.acceptsDomainContext) {
      out.push(diag({
        severity: 'warning',
        code: 'W-CTX-001',
        title: 'Domain context on a non-Common type',
        message: `${label(project, e.id)} declares a domain context, but only Common Domain types use one. The context is ignored.`,
        affected: [e.id],
      }));
    }
    if (!e.name.trim() && e.type !== JUNCTION_TYPE) {
      out.push(diag({ severity: 'recommendation', code: 'R-NAME-001', title: 'Unnamed element', message: `An ${typeLabel(edition, e.type)} has no name. Names make views, search and published output readable.`, affected: [e.id] }));
    }
  }

  // Relationships: references and legality.
  const typeOf = (id: string): string | undefined => project.elements[id]?.type ?? (project.relationships[id] ? 'relationship' : undefined);
  for (const r of Object.values(project.relationships)) {
    const st = typeOf(r.source);
    const tt = typeOf(r.target);
    if (!st || !tt) {
      out.push(diag({
        severity: 'error',
        code: 'E-REF-001',
        title: 'Dangling relationship reference',
        message: `${label(project, r.id)} refers to a missing ${!st ? 'source' : 'target'} (${!st ? r.source : r.target}).`,
        affected: [r.id],
        repairs: [{ kind: 'delete-concepts', label: 'Delete relationship', conceptIds: [r.id] }],
      }));
      continue;
    }
    if (st === 'relationship' || tt === 'relationship') {
      if (r.type !== 'association' && r.type !== 'aggregation' && r.type !== 'composition') {
        out.push(diag({
          severity: 'error',
          code: 'E-REL-003',
          title: 'Relationship endpoint not supported',
          message: `${label(project, r.id)} connects to a relationship. This build supports relationship endpoints only for association, aggregation and composition, pending C260 review.`,
          affected: [r.id],
        }));
      }
      continue;
    }
    const check = checkRelationship(edition, st, r.type, tt);
    if (!check.allowed) {
      const ex = explainExclusion(edition, st, r.type, tt);
      const repairs: Repair[] = [];
      if (ex.reverseAllowed) repairs.push({ kind: 'reverse-relationship', label: 'Reverse direction', relationshipId: r.id });
      for (const alt of ex.alternatives.slice(0, 3)) {
        repairs.push({ kind: 'change-relationship-type', label: `Change to ${typeLabel(edition, alt)}`, relationshipId: r.id, to: alt });
      }
      repairs.push({ kind: 'delete-concepts', label: 'Delete relationship', conceptIds: [r.id] });
      out.push(diag({
        severity: 'error',
        code: 'E-REL-001',
        title: 'Relationship not permitted',
        message: `${ex.reason} From ${label(project, r.source)} to ${label(project, r.target)}.`,
        affected: [r.id, r.source, r.target],
        repairs,
      }));
    } else if (check.status === 'unresolved') {
      out.push(diag({
        severity: 'warning',
        code: 'W-REL-002',
        title: 'Relationship rests on an unresolved rule',
        message: `${label(project, r.id)} is accepted by rule ${check.rules[0]?.id}, which is unresolved against C260. ${check.rules[0]?.note ?? ''}`.trim(),
        affected: [r.id],
        ruleId: check.rules[0]?.id,
      }));
    }
    if (r.type === 'access' && !r.accessMode) {
      out.push(diag({ severity: 'info', code: 'I-ACC-001', title: 'Access mode not set', message: `${label(project, r.id)} has no access mode; it is shown as plain access.`, affected: [r.id] }));
    }
  }

  // Junctions: one relationship type, and legal across the junction.
  let index: RelationshipIndex | undefined;
  for (const j of Object.values(project.elements).filter((e) => e.type === JUNCTION_TYPE)) {
    index ??= indexRelationships(project);
    const incoming = index.byTarget.get(j.id) ?? [];
    const outgoing = index.bySource.get(j.id) ?? [];
    const types = new Set([...incoming, ...outgoing].map((r) => r.type));
    if (incoming.length === 0 || outgoing.length === 0) {
      out.push(diag({ severity: 'warning', code: 'W-JCT-001', title: 'Incomplete junction', message: `A ${j.junctionType ?? 'and'} junction needs at least one incoming and one outgoing relationship.`, affected: [j.id] }));
    }
    if (types.size > 1) {
      out.push(diag({
        severity: 'error',
        code: 'E-JCT-001',
        title: 'Junction mixes relationship types',
        message: `Relationships through one junction must share a type; found ${[...types].map((t) => typeLabel(edition, t)).join(', ')}.`,
        affected: [j.id, ...incoming.map((r) => r.id), ...outgoing.map((r) => r.id)],
      }));
      continue;
    }
    const relType = [...types][0];
    if (!relType) continue;
    const targets = junctionEnds(project, index, j.id, 'out', new Set());
    for (const src of junctionEnds(project, index, j.id, 'in', new Set())) {
      for (const tgt of targets) {
        const check = checkRelationship(edition, project.elements[src].type, relType, project.elements[tgt].type);
        if (!check.allowed) {
          out.push(diag({
            severity: 'error',
            code: 'E-JCT-002',
            title: 'Relationship through junction not permitted',
            message: `${check.reason} The junction joins ${label(project, src)} to ${label(project, tgt)}.`,
            affected: [j.id, src, tgt],
          }));
        }
      }
    }
  }

  // Views: occurrence references.
  for (const v of project.views) {
    const nodeIds = new Map(v.nodes.map((n) => [n.id, n]));
    for (const n of v.nodes) {
      if (!project.elements[n.conceptId]) {
        out.push(diag({
          severity: 'error',
          code: 'E-VIEW-001',
          title: 'View shows a missing element',
          message: `View “${v.name}” has an occurrence of ${n.conceptId}, which is not in the model.`,
          affected: [n.id],
          viewId: v.id,
          repairs: [{ kind: 'remove-occurrences', label: 'Remove from view', viewId: v.id, occurrenceIds: [n.id] }],
        }));
      }
    }
    for (const c of v.connections) {
      const rel = project.relationships[c.relationshipId];
      const s = nodeIds.get(c.sourceNodeId);
      const t = nodeIds.get(c.targetNodeId);
      if (!rel || !s || !t || s.conceptId !== rel.source || t.conceptId !== rel.target) {
        out.push(diag({
          severity: 'error',
          code: 'E-VIEW-002',
          title: 'View connection does not match its relationship',
          message: `A connection in view “${v.name}” refers to a missing relationship or to occurrences that do not show its source and target.`,
          affected: [c.id],
          viewId: v.id,
          repairs: [{ kind: 'remove-occurrences', label: 'Remove from view', viewId: v.id, occurrenceIds: [c.id] }],
        }));
      }
    }
  }

  // Modelling recommendations.
  const connected = new Set<string>();
  for (const r of Object.values(project.relationships)) {
    connected.add(r.source);
    connected.add(r.target);
  }
  const shown = new Set(project.views.flatMap((v) => v.nodes.map((n) => n.conceptId)));
  const byName = new Map<string, string[]>();
  for (const e of Object.values(project.elements)) {
    if (e.type === JUNCTION_TYPE) continue;
    if (!connected.has(e.id) && e.type !== 'grouping') {
      out.push(diag({ severity: 'recommendation', code: 'R-ORPH-001', title: 'Element has no relationships', message: `${label(project, e.id)} is not related to anything. Connect it or consider whether it belongs in the model.`, affected: [e.id] }));
    }
    if (!shown.has(e.id)) {
      out.push(diag({
        severity: 'info',
        code: 'I-VIEW-001',
        title: 'Element not shown in any view',
        message: `${label(project, e.id)} exists in the model but appears in no view.`,
        affected: [e.id],
        repairs: [{ kind: 'delete-concepts', label: 'Delete from model', conceptIds: [e.id] }],
      }));
    }
    if (e.name.trim()) {
      const key = `${e.type}|${e.name.trim().toLowerCase()}`;
      byName.set(key, [...(byName.get(key) ?? []), e.id]);
    }
  }
  for (const ids of byName.values()) {
    if (ids.length > 1) {
      out.push(diag({ severity: 'warning', code: 'W-NAME-001', title: 'Duplicate name and type', message: `${ids.length} elements share the name ${label(project, ids[0])} and type ${typeLabel(edition, project.elements[ids[0]].type)}. If they are one concept, reuse it in views instead of duplicating it.`, affected: ids }));
    }
  }

  // Generated views keep their query when referenced elements are deleted; say so.
  for (const g of project.generatedViews ?? []) {
    const refs = [...(g.query.focus?.elementIds ?? []), ...(g.layout.rootIds ?? []), ...(g.query.architectureState ? [g.query.architectureState] : [])];
    const missing = [...new Set(refs.filter((id) => !Object.hasOwn(project.elements, id)))];
    if (missing.length) {
      out.push(diag({
        severity: 'warning',
        code: 'W-GEN-001',
        title: 'Generated view refers to missing elements',
        message: `Generated view “${g.name}” refers to ${missing.length} element(s) that are no longer in the model (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', …' : ''}). They are ignored when the view is shown.`,
        affected: [],
      }));
    }
  }

  // Interaction pattern (3.2 interactions became collaboration-assigned behaviour).
  let aggregated: Map<string, number> | undefined;
  for (const r of Object.values(project.relationships)) {
    if (r.type !== 'assignment') continue;
    const s = project.elements[r.source];
    const t = project.elements[r.target];
    if (s?.type === 'collaboration' && (t?.type === 'process' || t?.type === 'function')) {
      if (!aggregated) {
        aggregated = new Map();
        for (const x of Object.values(project.relationships)) if (x.type === 'aggregation') aggregated.set(x.source, (aggregated.get(x.source) ?? 0) + 1);
      }
      const members = aggregated.get(s.id) ?? 0;
      if (members < 2) {
        out.push(diag({
          severity: 'recommendation',
          code: 'R-COLLAB-001',
          title: 'Collaboration with fewer than two participants',
          message: `${label(project, s.id)} performs ${label(project, t.id)} but aggregates ${members} participant(s). Joint behaviour usually involves at least two.`,
          affected: [s.id, t.id],
        }));
      }
    }
  }

  out.push(diag({
    severity: 'info',
    code: 'I-RULES-001',
    title: 'Provisional rules package',
    message: `Checks use ${RULES_PACKAGE.revision}: ${RULES_PACKAGE.basis}`,
    affected: [project.id],
  }));

  return out.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
}

/** Relationships by source and by target, each list in project order. */
interface RelationshipIndex {
  bySource: Map<string, Relationship[]>;
  byTarget: Map<string, Relationship[]>;
}

function indexRelationships(project: Project): RelationshipIndex {
  const bySource = new Map<string, Relationship[]>();
  const byTarget = new Map<string, Relationship[]>();
  for (const r of Object.values(project.relationships)) {
    (bySource.get(r.source) ?? bySource.set(r.source, []).get(r.source)!).push(r);
    (byTarget.get(r.target) ?? byTarget.set(r.target, []).get(r.target)!).push(r);
  }
  return { bySource, byTarget };
}

/** Non-junction elements reached by following relationships into (in) or out of (out) a junction chain. */
export function resolveJunctionEnds(project: Project, junctionId: string, dir: 'in' | 'out', seen = new Set<string>()): string[] {
  return junctionEnds(project, indexRelationships(project), junctionId, dir, seen);
}

function junctionEnds(project: Project, index: RelationshipIndex, junctionId: string, dir: 'in' | 'out', seen: Set<string>): string[] {
  if (seen.has(junctionId)) return [];
  seen.add(junctionId);
  const rels = (dir === 'in' ? index.byTarget : index.bySource).get(junctionId) ?? [];
  const ends: string[] = [];
  for (const r of rels) {
    const other = dir === 'in' ? r.source : r.target;
    const el = project.elements[other];
    if (!el) continue;
    if (el.type === JUNCTION_TYPE) ends.push(...junctionEnds(project, index, other, dir, seen));
    else ends.push(other);
  }
  return [...new Set(ends)];
}

export function countBySeverity(diagnostics: Diagnostic[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { error: 0, warning: 0, recommendation: 0, info: 0 };
  for (const d of diagnostics) counts[d.severity] += 1;
  return counts;
}

/** Edit commits and publishing require a graph with no Errors (PLAN.md 2.2). */
export function isCommittable(project: Project): boolean {
  return validateProject(project).every((d) => d.severity !== 'error');
}
