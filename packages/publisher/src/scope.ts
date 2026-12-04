import type { Element, Project, Relationship, Scenario, View } from '@enterarch/archimate-core';
import type { PublishIncludes, PublishOptions } from './types.ts';

/**
 * Scope and redaction (PLAN.md 2.9). Pure and synchronous so the Publish dialog can
 * preview exactly what buildBundle will package. Never mutates the input project.
 */

export interface ScopeResult {
  project: Project;
  runs: unknown[];
  redactions: string[];
  includes: PublishIncludes;
  errors: string[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function listPhrase(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** Keep the selected views and only the concepts they show; keep the graph closed. */
function selectContent(project: Project, viewIds: string[]): { project: Project; errors: string[]; note: string } {
  const errors: string[] = [];
  if (viewIds.length === 0) errors.push('Selected content needs at least one view.');
  const known = new Set(project.views.map((v) => v.id));
  const unknown = viewIds.filter((id) => !known.has(id));
  if (unknown.length) errors.push(`Unknown view id(s): ${unknown.join(', ')}.`);
  const wanted = new Set(viewIds);
  const views = project.views.filter((v) => wanted.has(v.id));

  const elementIds = new Set<string>();
  const shownRelationshipIds = new Set<string>();
  for (const v of views) {
    for (const n of v.nodes) if (Object.hasOwn(project.elements, n.conceptId)) elementIds.add(n.conceptId);
    for (const c of v.connections) if (Object.hasOwn(project.relationships, c.relationshipId)) shownRelationshipIds.add(c.relationshipId);
  }
  // Drop relationships whose endpoints are excluded, repeating for relationship-on-relationship chains.
  const relationshipIds = new Set(shownRelationshipIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of relationshipIds) {
      const r = project.relationships[id];
      const kept = (end: string) => elementIds.has(end) || relationshipIds.has(end);
      if (!kept(r.source) || !kept(r.target)) {
        relationshipIds.delete(id);
        changed = true;
      }
    }
  }
  const elements: Record<string, Element> = {};
  for (const [id, e] of Object.entries(project.elements)) if (elementIds.has(id)) elements[id] = e;
  const relationships: Record<string, Relationship> = {};
  for (const [id, r] of Object.entries(project.relationships)) if (relationshipIds.has(id)) relationships[id] = r;
  const scopedViews: View[] = views.map((v) => {
    const nodes = v.nodes.filter((n) => elementIds.has(n.conceptId));
    const nodeIds = new Set(nodes.map((n) => n.id));
    return {
      ...v,
      nodes,
      connections: v.connections.filter((c) => relationshipIds.has(c.relationshipId) && nodeIds.has(c.sourceNodeId) && nodeIds.has(c.targetNodeId)),
    };
  });
  const excludedElements = Object.keys(project.elements).length - elementIds.size;
  const excludedRelationships = Object.keys(project.relationships).length - relationshipIds.size;
  const excludedViews = project.views.length - scopedViews.length;
  const note =
    `Selected content: ${plural(scopedViews.length, 'view')} of ${project.views.length}. ` +
    `${plural(excludedElements, 'element')}, ${plural(excludedRelationships, 'relationship')} and ${plural(excludedViews, 'view')} outside the selection are not included.`;
  return { project: { ...project, elements, relationships, views: scopedViews }, errors, note };
}

function redactDocumentation(project: Project): { project: Project; note: string } {
  let els = 0;
  let rels = 0;
  let views = 0;
  const elements = Object.fromEntries(
    Object.entries(project.elements).map(([id, e]) => {
      if (e.documentation) els += 1;
      return [id, { ...e, documentation: '' }];
    }),
  );
  const relationships = Object.fromEntries(
    Object.entries(project.relationships).map(([id, r]) => {
      if (r.documentation) rels += 1;
      return [id, { ...r, documentation: '' }];
    }),
  );
  const scopedViews = project.views.map((v) => {
    if (v.documentation) views += 1;
    return { ...v, documentation: '' };
  });
  const parts: string[] = [];
  if (els) parts.push(plural(els, 'element'));
  if (rels) parts.push(plural(rels, 'relationship'));
  if (views) parts.push(plural(views, 'view'));
  if (project.description) parts.push('the project description');
  const note = parts.length
    ? `Documentation excluded: removed from ${listPhrase(parts)}.`
    : 'Documentation excluded (the included content had none).';
  return { project: { ...project, description: '', elements, relationships, views: scopedViews }, note };
}

function redactProperties(project: Project): { project: Project; note: string } {
  let els = 0;
  let rels = 0;
  const elements = Object.fromEntries(
    Object.entries(project.elements).map(([id, e]) => {
      if (e.properties.length) els += 1;
      return [id, { ...e, properties: [] }];
    }),
  );
  const relationships = Object.fromEntries(
    Object.entries(project.relationships).map(([id, r]) => {
      if (r.properties.length) rels += 1;
      return [id, { ...r, properties: [] }];
    }),
  );
  const parts: string[] = [];
  if (els) parts.push(plural(els, 'element'));
  if (rels) parts.push(plural(rels, 'relationship'));
  const note = parts.length
    ? `Properties excluded: removed from ${listPhrase(parts)}.`
    : 'Properties excluded (the included content had none).';
  return { project: { ...project, elements, relationships }, note };
}

/** Scenario overlays keyed by out-of-scope concepts would leak excluded ids; drop those keys. */
function scopeScenarios(scenarios: Scenario[], project: Project): { scenarios: Scenario[]; droppedKeys: number } {
  let droppedKeys = 0;
  const inScope = (id: string) => Object.hasOwn(project.elements, id) || Object.hasOwn(project.relationships, id);
  const out = scenarios.map((s) => {
    const parameters: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(s.parameters)) {
      if (inScope(key)) parameters[key] = value;
      else droppedKeys += 1;
    }
    return { ...s, parameters };
  });
  return { scenarios: out, droppedKeys };
}

/** True when any string or object key in `value` is one of `ids`. */
function mentionsAny(value: unknown, ids: ReadonlySet<string>): boolean {
  const stack: unknown[] = [value];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === 'string') {
      if (ids.has(v)) return true;
    } else if (Array.isArray(v)) stack.push(...v);
    else if (typeof v === 'object' && v !== null) {
      for (const [k, child] of Object.entries(v)) {
        if (ids.has(k)) return true;
        stack.push(child);
      }
    }
  }
  return false;
}

/**
 * Run records carry element ids, names and parameters from the whole model. Keep only records
 * of this project, and in a selected-content publication only records that mention nothing
 * outside the selection: a record cannot be trimmed without changing its results.
 */
function scopeRuns(sourceRuns: readonly unknown[], source: Project, project: Project, selected: boolean): { runs: unknown[]; notes: string[] } {
  const notes: string[] = [];
  const own = sourceRuns.filter((r) => typeof r === 'object' && r !== null && (r as { projectId?: unknown }).projectId === source.id);
  if (own.length < sourceRuns.length) notes.push(`Run records excluded: ${plural(sourceRuns.length - own.length, 'record')} not from this project.`);
  if (!selected) return { runs: own, notes };
  const outside = new Set<string>();
  for (const id of Object.keys(source.elements)) if (!Object.hasOwn(project.elements, id)) outside.add(id);
  for (const id of Object.keys(source.relationships)) if (!Object.hasOwn(project.relationships, id)) outside.add(id);
  const runs = outside.size ? own.filter((r) => !mentionsAny(r, outside)) : own;
  if (runs.length < own.length) {
    notes.push(`Run records excluded: ${plural(own.length - runs.length, 'run')} ${own.length - runs.length === 1 ? 'refers' : 'refer'} to elements or relationships outside the selected content.`);
  }
  return { runs, notes };
}

export function scopeProject(source: Project, options: PublishOptions): ScopeResult {
  const redactions: string[] = [];
  const errors: string[] = [];
  let project: Project = { ...source };

  if (options.scope === 'selected-content') {
    const selected = selectContent(project, options.viewIds ?? []);
    errors.push(...selected.errors);
    project = selected.project;
    redactions.push(selected.note);
  } else if (options.scope !== 'full-model') {
    errors.push(`Unknown publish scope “${String(options.scope)}”.`);
  }

  // Generated-view definitions query the whole model and may name out-of-scope elements.
  const generated = source.generatedViews ?? [];
  if (options.scope === 'selected-content' && generated.length) {
    project = { ...project, generatedViews: [] };
    redactions.push(`Generated view definitions excluded: ${plural(generated.length, 'definition')} not included in a selected-content publication.`);
  } else if (!options.includeDocumentation && generated.some((g) => g.documentation)) {
    project = { ...project, generatedViews: generated.map((g) => ({ ...g, documentation: '' })) };
  }

  if (!options.includeDocumentation) {
    const r = redactDocumentation(project);
    project = r.project;
    redactions.push(r.note);
  }
  if (!options.includeProperties) {
    const r = redactProperties(project);
    project = r.project;
    redactions.push(r.note);
  }

  let runs: unknown[] = [];
  const sourceRuns = options.runs ?? [];
  if (options.includeScenarios) {
    const scoped = options.scope === 'selected-content' ? scopeScenarios(source.scenarios, project) : { scenarios: source.scenarios, droppedKeys: 0 };
    project = { ...project, scenarios: scoped.scenarios };
    if (scoped.droppedKeys) {
      redactions.push(`Scenario parameters for ${plural(scoped.droppedKeys, 'out-of-scope concept')} removed.`);
    }
    const scopedRuns = scopeRuns(sourceRuns, source, project, options.scope === 'selected-content');
    runs = scopedRuns.runs;
    redactions.push(...scopedRuns.notes);
  } else {
    project = { ...project, scenarios: [] };
    if (source.scenarios.length) redactions.push(`Scenario overlays excluded: ${plural(source.scenarios.length, 'scenario')} not included.`);
    if (sourceRuns.length) redactions.push(`Run records excluded: ${plural(sourceRuns.length, 'run')} not included.`);
  }

  const lastViewId = project.views.some((v) => v.id === project.workspace.lastViewId) ? project.workspace.lastViewId : project.views[0]?.id;
  project = { ...project, workspace: { ...project.workspace, lastViewId } };
  if (lastViewId === undefined) delete project.workspace.lastViewId;

  return {
    project,
    runs,
    redactions,
    errors,
    includes: {
      views: project.views.length,
      elements: Object.keys(project.elements).length,
      relationships: Object.keys(project.relationships).length,
      scenarios: project.scenarios.length,
      runs: runs.length,
    },
  };
}
