import {
  deleteFromModel,
  elementType,
  getEdition,
  legacy32NamesFor,
  legacy32TypeFor,
  relationshipType,
  reverseRelationship,
  typeLabel,
  updateRelationship,
  type DomainId,
  type ElementTypeDef,
  type Project,
  type Relationship,
  type RelationshipTypeId,
} from '@hexarch/archimate-core';
import { RELATIONSHIP_ORDER, RULES_PACKAGE, checkRelationship, explainExclusion, validateProject, type Diagnostic } from '@hexarch/archimate-rules';
import { catalogueEntry, instantiate, runQuery, type CatalogueEntry, type QueryResult } from '@hexarch/archimate-views';
import { IMPACT_POLICY, relationshipDirection } from '@hexarch/analysis';
import { createRun, type CapacityRunRecord, type ImpactRunRecord, type RiskRunRecord, type RunRecord, type ScenarioSpec } from '@hexarch/simulation';
import {
  COMPARISONS,
  IMPACT_MODEL,
  IMPACT_SCENARIO,
  VIEW_MODEL,
  type ComparisonClaim,
  type ComparisonDef,
  type ComparisonTask,
  type ConnectMultiTask,
  type ConnectTask,
  type ImpactClaim,
  type ImpactTask,
  type RepairProblem,
  type RepairTask,
  type SelectionTask,
  type ViewFilterTask,
} from './tasks.ts';

/**
 * Checkers for the formative challenges (PLAN.md 2.12). Standard legality is checked first
 * (rule engine or validator), then the task objective. Expected answers come from the rule
 * engine, the view catalogue query or an engine run on the fixture, never from a stored key.
 * Pure: no React, no store.
 */

const ED = 'archimate-4' as const;

export type Outcome = 'correct' | 'partial' | 'incorrect';

export interface FeedbackItem {
  kind: 'ok' | 'missing' | 'extra' | 'error' | 'note';
  text: string;
}

export interface Feedback {
  outcome: Outcome;
  title: string;
  message: string;
  items?: FeedbackItem[];
  /** Plain-language repair path (what to do next). */
  repair?: string;
}

/** Shown with every rule-based answer: the rules are provisional. */
export const PROVISIONAL_NOTE = `Checked against HEXarch’s provisional rules (${RULES_PACKAGE.revision}), not against the licensed ArchiMate 4 specification (C260).`;

export const label = (typeId: string): string => typeLabel(ED, typeId);

/** The ArchiMate 3.2 name Archi uses for a type (with a domain context when one is known). */
export function archiName(typeId: string, ctx?: DomainId): string {
  if (ctx) {
    const m = legacy32TypeFor({ type: typeId, domainContext: ctx });
    if (m) return m.name;
  }
  const names = legacy32NamesFor(typeId);
  const BY_CONTEXT = ', by domain context';
  if (!names.endsWith(BY_CONTEXT)) return names;
  // "Business Process, Application Process or Technology Process, by domain context" → compact form.
  const own = label(typeId);
  const prefixes = names
    .slice(0, -BY_CONTEXT.length)
    .split(/, | or /)
    .map((n) => (n.endsWith(` ${own}`) ? n.slice(0, -own.length - 1) : n));
  return `${prefixes.join('/')} ${own} (by domain context)`;
}

export function fmt(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return String(x);
  return String(Number(x.toPrecision(digits)));
}

const pct = (x: number) => `${fmt(x * 100)}%`;

export function nameOf(project: Project, id: string): string {
  const e = project.elements[id];
  return `“${e?.name || id}”`;
}

export function describeRelationship(project: Project, r: Pick<Relationship, 'type' | 'source' | 'target' | 'accessMode'>): string {
  const mode = r.type === 'access' && r.accessMode && r.accessMode !== 'access' ? ` (${r.accessMode})` : '';
  return `${label(r.type)}${mode} from ${nameOf(project, r.source)} to ${nameOf(project, r.target)}`;
}

const DERIVED = ' It is permitted as a derived relationship (a shortcut over a chain of direct relationships).';

function ruleText(check: ReturnType<typeof checkRelationship>): string {
  const rule = check.rules[0];
  if (!rule) return '';
  return `${rule.explanation} (rule ${check.rules.map((r) => r.id).join(', ')}, ${check.status}).${check.basis === 'derived-eligible' ? DERIVED : ''}`;
}

/* ── 1. Selection ─────────────────────────────────────────────────────────────── */

function aspectHint(def: ElementTypeDef): string {
  if (def.domain === 'motivation') return 'an intention, statement or reason (a motivation element)';
  if (def.domain === 'strategy') return 'something described at strategy level, independent of how it is realized';
  switch (def.aspect) {
    case 'active-structure':
      return def.subAspect === 'external' ? 'an access point through which something is offered (external active structure)' : 'someone or something that performs behaviour, or a responsibility they take on (internal active structure)';
    case 'behavior':
      if (def.subAspect === 'event') return 'something that happens at a moment in time';
      if (def.subAspect === 'external') return 'an offering made available to others (external behaviour)';
      return 'something that is done (internal behaviour)';
    case 'passive-structure':
      return 'something that is used or produced (passive structure)';
    default:
      return 'a combination of other concepts';
  }
}

export function checkSelection(task: SelectionTask, typeId: string): Feedback {
  const def = elementType(ED, typeId);
  const best = task.accept[0];
  const bestDef = elementType(ED, best.typeId)!;
  const hit = task.accept.find((a) => a.typeId === typeId);
  if (!def) return { outcome: 'incorrect', title: 'Unknown type', message: `“${typeId}” is not in the ArchiMate 4 inventory of this build.` };
  if (hit) {
    const others = task.accept.filter((a) => a !== hit).map((a) => label(a.typeId));
    const items: FeedbackItem[] = [{ kind: 'note', text: `In Archi (ArchiMate 3.2): ${archiName(hit.typeId, hit.ctx)}.` }];
    if (others.length) items.push({ kind: 'note', text: `Also accepted: ${others.join(', ')}.` });
    return {
      outcome: 'correct',
      title: hit === best ? 'Correct' : 'Accepted',
      message: hit === best ? `${def.name}: ${def.meaning}` : `${def.name}: ${def.meaning} ${hit.note ?? ''} The closest fit is ${bestDef.name}: ${bestDef.meaning}`,
      items,
    };
  }
  return {
    outcome: 'incorrect',
    title: 'Not the best fit',
    message: `${def.name} means: ${def.meaning} That is not what the description names.`,
    repair: `Ask what the description names. Here it is ${aspectHint(bestDef)}. Compare the meanings of the remaining options with that.`,
  };
}

/* ── 2. Connect from and to ───────────────────────────────────────────────────── */

/** Single choice ("Choose a relationship"): legality first, then whether it says what the statement says. */
export function checkRelationshipChoice(task: ConnectTask, relationship: RelationshipTypeId): Feedback {
  const check = checkRelationship(ED, task.source, relationship, task.target);
  if (!check.allowed) {
    const ex = explainExclusion(ED, task.source, relationship, task.target);
    return {
      outcome: 'incorrect',
      title: 'Not permitted',
      message: ex.reason,
      repair: ex.alternatives.length
        ? `Permitted between these types: ${ex.alternatives.map(label).join(', ')}. Pick the one that says what the statement says.${ex.reverseAllowed ? ` ${label(relationship)} is permitted the other way round, but the statement fixes the direction.` : ''}`
        : 'No specific relationship is permitted between these types in this build.',
    };
  }
  if (!task.intent.includes(relationship)) {
    return {
      outcome: 'partial',
      title: 'Permitted, but not what the statement says',
      message: `${label(relationship)} is permitted between these types: ${relationshipType(ED, relationship)?.meaning ?? ''}`,
      repair: 'Read the statement again: what does the first element do to the second? Choose the relationship whose meaning matches that.',
    };
  }
  const also = task.intent.filter((r) => r !== relationship && checkRelationship(ED, task.source, r, task.target).allowed);
  return {
    outcome: 'correct',
    title: 'Correct',
    message: ruleText(check),
    items: also.length ? [{ kind: 'note', text: `Also accepted: ${also.map(label).join(', ')}.` }] : undefined,
  };
}

type Triple = { source: string; relationship: RelationshipTypeId; target: string };

function tripleFor(task: ConnectMultiTask, candidate: string): Triple {
  switch (task.kind) {
    case 'from':
      return { source: task.source, relationship: task.relationship, target: candidate };
    case 'to':
      return { source: candidate, relationship: task.relationship, target: task.target };
    case 'statement':
      return { source: task.source, relationship: candidate as RelationshipTypeId, target: task.target };
  }
}

/** Candidates that are right: permitted by the rule engine (and, for statements, fitting the intent). */
export function expectedConnectMulti(task: ConnectMultiTask): string[] {
  return task.candidates.filter((c) => {
    const t = tripleFor(task, c);
    if (!checkRelationship(ED, t.source, t.relationship, t.target).allowed) return false;
    return task.kind !== 'statement' || task.intent.includes(c as RelationshipTypeId);
  });
}

export function checkConnectMulti(task: ConnectMultiTask, selected: string[]): Feedback {
  const chosen = new Set(selected);
  const expected = new Set(expectedConnectMulti(task));
  const items: FeedbackItem[] = [];
  const ok: FeedbackItem[] = [];
  for (const c of task.candidates) {
    const t = tripleFor(task, c);
    const check = checkRelationship(ED, t.source, t.relationship, t.target);
    if (chosen.has(c) && !check.allowed) {
      items.push({ kind: 'error', text: `${label(c)}: not permitted. ${check.reason}` });
    } else if (chosen.has(c) && !expected.has(c)) {
      items.push({ kind: 'extra', text: `${label(c)}: permitted, but it does not say this. ${relationshipType(ED, c)?.meaning ?? ''}` });
    } else if (!chosen.has(c) && expected.has(c)) {
      items.push({ kind: 'missing', text: `${label(c)}: also right. ${ruleText(check)}` });
    } else if (chosen.has(c)) {
      ok.push({ kind: 'ok', text: `${label(c)}: ${ruleText(check)}` });
    }
  }
  if (items.length === 0) {
    return { outcome: 'correct', title: 'Correct', message: `All ${expected.size} right answers, and nothing else.`, items: ok };
  }
  const illegal = items.some((i) => i.kind === 'error');
  return {
    outcome: illegal ? 'incorrect' : 'partial',
    title: illegal ? 'Some choices are not permitted' : 'Not complete yet',
    message: `${[...chosen].filter((c) => expected.has(c)).length} of ${expected.size} right answers selected.`,
    items,
    repair: illegal
      ? 'Remove the choices the rules do not permit; each one says what is missing. Then look for any other permitted ends.'
      : task.kind === 'statement'
        ? 'Keep only relationships whose meaning matches the statement, and add every permitted one that does.'
        : 'More than one end is permitted: go through each option and ask whether a rule allows it.',
  };
}

/* ── 3. Model repair ──────────────────────────────────────────────────────────── */

export interface RepairFix {
  remove: boolean;
  reverse: boolean;
  type: RelationshipTypeId;
}

export function defaultFixes(task: RepairTask, project: Project): Record<string, RepairFix> {
  return Object.fromEntries(task.problems.map((pr) => [pr.relationshipId, { remove: false, reverse: false, type: project.relationships[pr.relationshipId].type }]));
}

/** Apply fixes to a copy (core ops never mutate their input). */
export function applyFixes(project: Project, fixes: Record<string, RepairFix>): Project {
  let p = project;
  for (const [rid, f] of Object.entries(fixes)) {
    const r = p.relationships[rid];
    if (!r) continue;
    if (f.remove) {
      p = deleteFromModel(p, [rid]);
      continue;
    }
    if (f.type !== r.type) {
      p = updateRelationship(p, rid, {
        type: f.type,
        accessMode: f.type === 'access' ? (r.accessMode ?? 'access') : undefined,
        influenceStrength: f.type === 'influence' ? r.influenceStrength : undefined,
        directed: f.type === 'association' ? r.directed : undefined,
      });
    }
    if (f.reverse) p = reverseRelationship(p, rid);
  }
  return p;
}

export function fixLabel(f: RepairFix, current: RelationshipTypeId): string {
  if (f.remove) return 'Remove the relationship';
  if (f.type !== current) return `Change to ${label(f.type)}${f.reverse ? ' and reverse the direction' : ''}`;
  return f.reverse ? 'Reverse the direction' : 'Leave as is';
}

function intentHolds(project: Project, problem: RepairProblem): boolean {
  const { source, target, types } = problem.intent;
  return Object.values(project.relationships).some((r) => r.source === source && r.target === target && types.includes(r.type));
}

/** Single-relationship fixes for one problem that are permitted and keep its intent (for "also accepted"). */
export function passingFixes(project: Project, problem: RepairProblem): RepairFix[] {
  const r = project.relationships[problem.relationshipId];
  const out: RepairFix[] = [];
  for (const reverse of [false, true]) {
    for (const type of RELATIONSHIP_ORDER) {
      const [s, t] = reverse ? [r.target, r.source] : [r.source, r.target];
      if (s !== problem.intent.source || t !== problem.intent.target || !problem.intent.types.includes(type)) continue;
      if (checkRelationship(ED, project.elements[s].type, type, project.elements[t].type).allowed) out.push({ remove: false, reverse, type });
    }
  }
  return out;
}

export function checkRepair(task: RepairTask, original: Project, fixes: Record<string, RepairFix>): Feedback & { repaired: Project; errors: Diagnostic[] } {
  const repaired = applyFixes(original, fixes);
  const errors = validateProject(repaired).filter((d) => d.severity === 'error');
  const problemNo = (d: Diagnostic) => task.problems.findIndex((pr) => d.affected.includes(pr.relationshipId)) + 1;
  if (errors.length) {
    return {
      repaired,
      errors,
      outcome: 'incorrect',
      title: `The validator still reports ${errors.length} error${errors.length > 1 ? 's' : ''}`,
      message: 'Legality comes first: a repaired model must have zero errors before its meaning is checked.',
      items: errors.map((d) => {
        const n = problemNo(d);
        const rel = d.affected.map((id) => repaired.relationships[id]).find(Boolean);
        return { kind: 'error', text: `${n ? `Problem ${n}` : d.title}: ${rel ? `${describeRelationship(repaired, rel)}. ` : ''}${d.message}` };
      }),
      repair: 'For each remaining error, change the relationship type, reverse its direction, or both, until a rule permits it. Removing it also clears the error, but then the model may stop saying what it should.',
    };
  }
  const lost = task.problems.map((pr, i) => ({ pr, i })).filter(({ pr }) => !intentHolds(repaired, pr));
  if (lost.length) {
    return {
      repaired,
      errors,
      outcome: 'partial',
      title: 'Valid, but the model no longer says what it should',
      message: 'Zero errors. The task intent is checked next, and it does not hold everywhere.',
      items: lost.map(({ pr, i }) => {
        const r = repaired.relationships[pr.relationshipId];
        return {
          kind: 'missing',
          text: `Problem ${i + 1}: it should say that ${pr.intentText.replace(/^The /, 'the ').replace(/\.$/, '')}. ${r ? `Your fix makes it say: ${describeRelationship(repaired, r)}, which means something else (${relationshipType(ED, r.type)?.meaning ?? ''}).` : 'Your fix removes the relationship, so the connection is lost.'}`,
        };
      }),
      repair: 'Keep the connection, but in a permitted form: ask which relationship type says the intended thing, then check that it runs in the right direction.',
    };
  }
  return {
    repaired,
    errors,
    outcome: 'correct',
    title: 'Repaired',
    message: 'Zero errors, and every relationship still says what the author meant.',
    items: task.problems.map((pr, i) => {
      const r = repaired.relationships[pr.relationshipId];
      const chosen = fixes[pr.relationshipId];
      const others = passingFixes(original, pr).filter((f) => !(f.type === chosen.type && f.reverse === chosen.reverse && !chosen.remove));
      return {
        kind: 'ok',
        text: `Problem ${i + 1}: ${describeRelationship(repaired, r)}.${others.length ? ` Also accepted: ${others.map((f) => fixLabel(f, original.relationships[pr.relationshipId].type)).join('; ')}.` : ''}`,
      };
    }),
  };
}

/* ── 4. View filtering ────────────────────────────────────────────────────────── */

let viewProject: Project | null = null;
export function viewModel(): Project {
  return (viewProject ??= VIEW_MODEL());
}

export function viewQuery(task: ViewFilterTask): { entry: CatalogueEntry; result: QueryResult } {
  const entry = catalogueEntry(task.catalogueId);
  if (!entry) throw new Error(`Unknown catalogue entry ${task.catalogueId}`);
  return { entry, result: runQuery(viewModel(), instantiate(entry).query) };
}

/** The elements of the generated view, from running the catalogue query on the fixture. */
export function expectedViewElements(task: ViewFilterTask): string[] {
  return viewQuery(task).result.elementIds;
}

const domainName = (id: string) => getEdition(ED).domains.find((d) => d.id === id)?.name ?? id;
const aType = (typeId: string) => `${/^[AEIOU]/.test(label(typeId)) ? 'an' : 'a'} ${label(typeId)}`;

function placedDomain(project: Project, id: string): { domain: string; declared: boolean } {
  const e = project.elements[id];
  const def = elementType(ED, e.type);
  const declared = Boolean(def?.acceptsDomainContext && e.domainContext);
  return { domain: declared ? e.domainContext! : (def?.domain ?? ''), declared };
}

function whyIncluded(project: Project, entry: CatalogueEntry, result: QueryResult, id: string): string {
  const inc = result.inclusion[id];
  const e = project.elements[id];
  if (inc?.reason === 'expand' && inc.via) {
    const r = project.relationships[inc.via];
    const other = r.source === id ? r.target : r.source;
    return `it is connected to ${nameOf(project, other)} by ${describeRelationship(project, r)}, and this view adds elements one step away over ${label(r.type)}`;
  }
  if (entry.query.elementTypes?.includes(e.type)) return `it is ${aType(e.type)}, one of the types this view lists`;
  const { domain, declared } = placedDomain(project, id);
  return `it belongs to the ${domainName(domain)} domain${declared ? ' (its declared domain context)' : ''}, which this view lists`;
}

function whyExcluded(project: Project, entry: CatalogueEntry, expected: Set<string>, id: string): string {
  const e = project.elements[id];
  const link = Object.values(project.relationships).find((r) => (r.source === id && expected.has(r.target)) || (r.target === id && expected.has(r.source)));
  const base = entry.query.domains?.length
    ? `it belongs to the ${domainName(placedDomain(project, id).domain)} domain, which this view does not list`
    : `it is ${aType(e.type)}, which is not one of the types this view lists`;
  return link ? `${base}, and the view does not follow ${describeRelationship(project, link)} to add it` : `${base}, and it is not one step from a listed element over a relationship the view follows`;
}

export function checkViewFilter(task: ViewFilterTask, selected: string[]): Feedback {
  const project = viewModel();
  const { entry, result } = viewQuery(task);
  const expected = new Set(result.elementIds);
  const chosen = new Set(selected);
  const missing = result.elementIds.filter((id) => !chosen.has(id));
  const extra = Object.keys(project.elements).filter((id) => chosen.has(id) && !expected.has(id));
  if (!missing.length && !extra.length) {
    return {
      outcome: 'correct',
      title: 'Correct',
      message: `These ${expected.size} elements make up the generated “${entry.name}” view.`,
      items: result.elementIds.map((id) => ({ kind: 'ok', text: `${nameOf(project, id)}: ${whyIncluded(project, entry, result, id)}.` })),
    };
  }
  return {
    outcome: extra.length ? 'incorrect' : 'partial',
    title: `${expected.size - missing.length} of ${expected.size} found${extra.length ? `, ${extra.length} that do not belong` : ''}`,
    message: missing.length && !extra.length ? 'Everything you selected belongs in the view, but some elements are missing.' : 'Compare your selection with how HEXarch builds this view.',
    items: [
      ...missing.map((id): FeedbackItem => ({ kind: 'missing', text: `${nameOf(project, id)}: ${whyIncluded(project, entry, result, id)}.` })),
      ...extra.map((id): FeedbackItem => ({ kind: 'extra', text: `${nameOf(project, id)} is not in the view: ${whyExcluded(project, entry, expected, id)}.` })),
    ],
    repair: 'Start from the types (or domain) the view lists, then add only the elements one step away over the relationships it follows, in the stated direction. Elements two steps away are not added.',
  };
}

/* ── 5. Impact interpretation ─────────────────────────────────────────────────── */

const FIXED_META = (name: string) => ({ scenarioName: name, modelHash: 'challenge-fixture', runId: `challenge-${name}`, now: () => '2026-12-04T00:00:00.000Z' });

/** Run a scenario on the current thread with fixed provenance (small fixtures only). */
export function runNow(project: Project, spec: ScenarioSpec, name: string): RunRecord {
  const run = createRun(project, spec, FIXED_META(name));
  run.runToEnd();
  return run.result();
}

let impactCache: { project: Project; run: ImpactRunRecord } | null = null;
export function impactRun(): { project: Project; run: ImpactRunRecord } {
  if (!impactCache) {
    const project = IMPACT_MODEL();
    impactCache = { project, run: runNow(project, IMPACT_SCENARIO.spec, IMPACT_SCENARIO.name) as ImpactRunRecord };
  }
  return impactCache;
}

const unit = () => impactRun().run.timeUnit;
const EPS = 1e-9;

export function expectedImpact(task: Extract<ImpactTask, { kind: 'affected' }>): string[] {
  return impactRun()
    .run.affected.filter((a) => a.depth > 0 && (task.within === undefined || a.firstTime <= task.within + EPS))
    .map((a) => a.elementId);
}

/** First-arrival path from a seed to `elementId` (seed first), from the engine's affected rows. */
export function impactPath(run: ImpactRunRecord, elementId: string): string[] {
  const byId = new Map(run.affected.map((a) => [a.elementId, a]));
  const path: string[] = [];
  let cur = byId.get(elementId);
  while (cur && path.length <= run.affected.length) {
    path.unshift(cur.elementId);
    cur = cur.fromElementId ? byId.get(cur.fromElementId) : undefined;
  }
  return path;
}

export function pathText(project: Project, run: ImpactRunRecord, path: string[]): string {
  const at = new Map(run.affected.map((a) => [a.elementId, a.firstTime]));
  return path.map((id) => `${nameOf(project, id)}${at.has(id) ? ` (${fmt(at.get(id)!)} ${run.timeUnit})` : ''}`).join(' → ');
}

/** Why impact does not travel between two elements along a relationship, under the impact convention. */
function directionText(project: Project, r: Relationship, from: string): string | null {
  const dir = relationshipDirection(IMPACT_POLICY, r);
  const forwardOk = dir === 'forward' || dir === 'both';
  const reverseOk = dir === 'reverse' || dir === 'both';
  const carries = r.source === from ? forwardOk : reverseOk;
  if (carries) return null;
  if (dir === 'none') return `${label(r.type)} does not carry impact under the impact convention`;
  if (r.type === 'access') {
    return r.accessMode === 'read' || r.accessMode === 'access' || !r.accessMode
      ? `${describeRelationship(project, r)}: read access carries impact from the data to the reader, not back`
      : `${describeRelationship(project, r)}: write access carries impact from the writer to the data, not back`;
  }
  return dir === 'forward'
    ? `impact flows along ${label(r.type)} from source to target only, here from ${nameOf(project, r.source)} to ${nameOf(project, r.target)}`
    : `impact flows along ${label(r.type)} from the part to the whole, here from ${nameOf(project, r.target)} to ${nameOf(project, r.source)}`;
}

function whyNotAffected(project: Project, run: ImpactRunRecord, id: string): string {
  const affected = new Set(run.affected.map((a) => a.elementId));
  const links = Object.values(project.relationships).filter((r) => (r.source === id && affected.has(r.target)) || (r.target === id && affected.has(r.source)));
  const reasons = links.map((r) => directionText(project, r, r.source === id ? r.target : r.source)).filter((x): x is string => Boolean(x));
  if (reasons.length) return reasons.join('; ');
  return 'no relationship connects it to an affected element';
}

export function checkImpactAffected(task: Extract<ImpactTask, { kind: 'affected' }>, selected: string[]): Feedback {
  const { project, run } = impactRun();
  const expected = expectedImpact(task);
  const exp = new Set(expected);
  const chosen = new Set(selected);
  const row = new Map(run.affected.map((a) => [a.elementId, a]));
  const missing = expected.filter((id) => !chosen.has(id));
  const extra = selected.filter((id) => !exp.has(id));
  /** The last step of the first-arrival path: where the impact came from, and over which relationship. */
  const reach = (id: string) => {
    const r = row.get(id)!;
    const rel = r.relationshipId ? project.relationships[r.relationshipId] : undefined;
    return `reached at ${fmt(r.firstTime)} ${unit()}${r.fromElementId ? ` from ${nameOf(project, r.fromElementId)}` : ''}${rel ? ` over ${label(rel.type)}${rel.type === 'access' && rel.accessMode ? ` (${rel.accessMode})` : ''}` : ''}`;
  };
  if (!missing.length && !extra.length) {
    const last = expected.reduce((a, b) => (row.get(b)!.firstTime > row.get(a)!.firstTime ? b : a));
    return {
      outcome: 'correct',
      title: 'Correct',
      message: `${expected.length} elements, as in the engine run. The longest path: ${pathText(project, run, impactPath(run, last))}.`,
      items: expected.map((id) => ({ kind: 'ok', text: `${nameOf(project, id)}: ${reach(id)}.` })),
    };
  }
  return {
    outcome: extra.length ? 'incorrect' : 'partial',
    title: `${expected.length - missing.length} of ${expected.length} found${extra.length ? `, ${extra.length} not affected${task.within !== undefined ? ' in time' : ''}` : ''}`,
    message: 'Compared with the impact propagation run on this model.',
    items: [
      ...missing.map((id): FeedbackItem => ({ kind: 'missing', text: `${nameOf(project, id)}: ${reach(id)}.` })),
      ...extra.map((id): FeedbackItem => {
        const r = row.get(id);
        if (r && r.depth === 0) return { kind: 'extra', text: `${nameOf(project, id)} is where the failure starts, not an element it reaches.` };
        if (r) return { kind: 'extra', text: `${nameOf(project, id)} is affected, but only at ${fmt(r.firstTime)} ${unit()}, after ${fmt(task.within ?? 0)} ${unit()}.` };
        return { kind: 'extra', text: `${nameOf(project, id)} is not affected: ${whyNotAffected(project, run, id)}.` };
      }),
    ],
    repair: 'Start at the failed element and follow only relationships that carry impact in their direction (serving, realization, assignment, triggering and flow from source to target; write access to the data; read access from the data to the reader). Add the delays along the way.',
  };
}

export function checkImpactPath(task: Extract<ImpactTask, { kind: 'path' }>, optionId: string): Feedback {
  const { project, run } = impactRun();
  const truth = impactPath(run, task.targetId);
  const option = task.options.find((o) => o.id === optionId);
  if (!option) return { outcome: 'incorrect', title: 'Choose a path', message: '' };
  if (option.path.join('>') === truth.join('>')) {
    return { outcome: 'correct', title: 'Correct', message: `The first arrival: ${pathText(project, run, truth)}.` };
  }
  let reason = 'every step carries impact, but this is not the path that arrives first';
  for (let i = 0; i < option.path.length - 1; i += 1) {
    const [a, b] = [option.path[i], option.path[i + 1]];
    const rels = Object.values(project.relationships).filter((r) => (r.source === a && r.target === b) || (r.source === b && r.target === a));
    if (!rels.length) {
      reason = `there is no relationship between ${nameOf(project, a)} and ${nameOf(project, b)}`;
      break;
    }
    const blocked = rels.map((r) => directionText(project, r, a));
    if (blocked.every(Boolean)) {
      reason = `from ${nameOf(project, a)} to ${nameOf(project, b)}: ${blocked[0]}`;
      break;
    }
  }
  return {
    outcome: 'incorrect',
    title: 'Not this path',
    message: `This path breaks: ${reason}.`,
    repair: 'Trace the impact step by step from the failed server. At each step use a relationship that exists in the diagram and carries impact in that direction.',
  };
}

export function impactClaimHolds(claim: ImpactClaim, project: Project, run: ImpactRunRecord): boolean {
  const affected = new Set(run.affected.map((a) => a.elementId));
  switch (claim.kind) {
    case 'read-access-shields': {
      const r = project.relationships[claim.relationshipId];
      return Boolean(r && r.type === 'access' && r.accessMode === 'read' && r.target === claim.elementId && relationshipDirection(IMPACT_POLICY, r) === 'reverse' && affected.has(r.source) && !affected.has(claim.elementId));
    }
    case 'no-data-object-affected':
      return !run.affected.some((a) => a.elementType === 'data-object');
    case 'stopped-by-time-limit':
      return run.termination === 'time-limit';
    case 'not-an-impact-rule':
      return false;
  }
}

export function checkImpactWhy(task: Extract<ImpactTask, { kind: 'why' }>, optionId: string): Feedback {
  const { project, run } = impactRun();
  const option = task.options.find((o) => o.id === optionId);
  if (!option) return { outcome: 'incorrect', title: 'Choose a statement', message: '' };
  if (impactClaimHolds(option.claim, project, run)) {
    return { outcome: 'correct', title: 'Correct', message: `${option.text} The impact convention: ${IMPACT_POLICY.description}` };
  }
  const dataObject = run.affected.find((a) => a.elementType === 'data-object');
  const why: Record<ImpactClaim['kind'], string> = {
    'stopped-by-time-limit': `The run ended because nothing was left to process (termination: ${run.termination ?? 'none'}), well before its time limit of ${fmt(run.params.maxTime)} ${run.timeUnit}.`,
    'no-data-object-affected': dataObject ? `${nameOf(project, dataObject.elementId)} is a data object, and it is affected at ${fmt(dataObject.firstTime)} ${run.timeUnit}.` : 'No data object is affected in this run, but that is not the reason here.',
    'not-an-impact-rule': 'The impact convention has no rule about applications or layers: it follows relationship types and directions only.',
    'read-access-shields': 'This does not match the run.',
  };
  return {
    outcome: 'incorrect',
    title: 'Not the reason',
    message: why[option.claim.kind],
    repair: `Look at the relationship between “Publish timetable” and ${nameOf(project, task.elementId)}: its type, its access mode and the direction the impact convention gives it.`,
  };
}

/* ── 6. Scenario comparison ───────────────────────────────────────────────────── */

const comparisonCache = new Map<string, { project: Project; a: RunRecord; b: RunRecord }>();
export function comparisonRuns(def: ComparisonDef): { project: Project; a: RunRecord; b: RunRecord } {
  let hit = comparisonCache.get(def.id);
  if (!hit) {
    const project = def.build();
    hit = { project, a: runNow(project, def.a.spec, def.a.name), b: runNow(project, def.b.spec, def.b.name) };
    comparisonCache.set(def.id, hit);
  }
  return hit;
}

export function comparisonDef(id: string): ComparisonDef {
  const def = COMPARISONS.find((c) => c.id === id);
  if (!def) throw new Error(`Unknown comparison ${id}`);
  return def;
}

const station = (r: RunRecord, id: string) => (r as CapacityRunRecord).stations.find((s) => s.elementId === id)!;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const quantile = (r: RunRecord, p: number) => (r as RiskRunRecord).quantiles.find((q) => q.p === p)!.value;
const within = (x: number, [lo, hi]: [number, number]) => x >= lo && x < hi;

export function comparisonClaimHolds(claim: ComparisonClaim, a: RunRecord, b: RunRecord): boolean {
  switch (claim.kind) {
    case 'wait-change':
      return within(station(a, claim.stationId).meanWait - station(b, claim.stationId).meanWait, claim.range);
    case 'wait-rises':
      return station(b, claim.stationId).meanWait > station(a, claim.stationId).meanWait;
    case 'bottleneck': {
      const stations = (a as CapacityRunRecord).stations;
      const busiest = stations.reduce((x, y) => (y.utilization > x.utilization ? y : x));
      return busiest.elementId === claim.stationId && (!claim.falls || station(b, claim.stationId).utilization < busiest.utilization);
    }
    case 'fewer-arrivals':
      return (b as CapacityRunRecord).stations[0].arrived < (a as CapacityRunRecord).stations[0].arrived;
    case 'mean-loss-change':
      return within((a as RiskRunRecord).summary.mean - (b as RiskRunRecord).summary.mean, claim.range);
    case 'mean-loss-rises':
      return (b as RiskRunRecord).summary.mean > (a as RiskRunRecord).summary.mean;
    case 'quantile-change': {
      const qa = quantile(a, claim.p);
      return qa > 0 && within((qa - quantile(b, claim.p)) / qa, claim.range);
    }
  }
}

/** Rows for the side-by-side table (text equivalent of the comparison). */
export function comparisonRows(def: ComparisonDef): { key: string; label: string; a: string; b: string }[] {
  const { project, a, b } = comparisonRuns(def);
  if (a.mode === 'capacity' && b.mode === 'capacity') {
    const rows: { key: string; label: string; a: string; b: string }[] = [];
    // Every station of either run, in order of first appearance; a dash where a run has no such station.
    const ids = [...new Set([...a.stations, ...b.stations].map((s) => s.elementId))];
    const cell = (r: CapacityRunRecord, id: string, value: (s: CapacityRunRecord['stations'][number]) => string) => {
      const s = r.stations.find((x) => x.elementId === id);
      return s ? value(s) : '—';
    };
    for (const id of ids) {
      const n = nameOf(project, id);
      const both = (value: (s: CapacityRunRecord['stations'][number]) => string) => ({ a: cell(a, id, value), b: cell(b, id, value) });
      rows.push({ key: `${id}-servers`, label: `${n}: servers`, ...both((s) => String(s.servers)) });
      rows.push({ key: `${id}-util`, label: `${n}: utilization`, ...both((s) => pct(s.utilization)) });
      rows.push({ key: `${id}-wait`, label: `${n}: mean wait`, ...both((s) => `${fmt(s.meanWait)} ${a.timeUnit}`) });
      rows.push({ key: `${id}-p95`, label: `${n}: 95th percentile wait`, ...both((s) => `${fmt(s.p95Wait)} ${a.timeUnit}`) });
    }
    rows.push({ key: 'arrived', label: `${capitalize(def.arrivals ?? 'arrivals')} arrived`, a: String(a.stations[0].arrived), b: String(b.stations[0].arrived) });
    rows.push({ key: 'latency', label: 'Mean time in system', a: `${fmt(a.endToEnd.meanLatency)} ${a.timeUnit}`, b: `${fmt(b.endToEnd.meanLatency)} ${b.timeUnit}` });
    return rows;
  }
  if (a.mode === 'monte-carlo-risk' && b.mode === 'monte-carlo-risk') {
    const u = a.params.unit;
    const rows = [
      { key: 'mean', label: 'Mean outage per term', a: `${fmt(a.summary.mean)} ${u}`, b: `${fmt(b.summary.mean)} ${u}` },
      { key: 'ci', label: '95% interval for the mean', a: `${fmt(a.summary.ci95[0])}–${fmt(a.summary.ci95[1])} ${u}`, b: `${fmt(b.summary.ci95[0])}–${fmt(b.summary.ci95[1])} ${u}` },
      { key: 'any', label: 'Chance of any outage in a term', a: pct(a.summary.pAnyLoss), b: pct(b.summary.pAnyLoss) },
      ...a.quantiles.map((q) => ({ key: `q${q.p}`, label: `P${fmt(q.p * 100)} of outage per term`, a: `${fmt(q.value)} ${u}`, b: `${fmt(quantile(b, q.p))} ${u}` })),
      ...a.perElement.map((e) => {
        const eb = b.perElement.find((x) => x.elementId === e.elementId)!;
        return { key: `share-${e.elementId}`, label: `${nameOf(project, e.elementId)}: share of the mean`, a: pct(e.share), b: pct(eb.share) };
      }),
    ];
    return rows;
  }
  return [];
}

/** Plain-language summary of the numbers that decide a comparison task. */
export function comparisonExplanation(task: ComparisonTask): string {
  const def = comparisonDef(task.comparisonId);
  const { project, a, b } = comparisonRuns(def);
  if (a.mode === 'capacity' && b.mode === 'capacity') {
    // A task about one station's wait states that wait; any other task, the busiest station and the arrivals.
    const waitClaim = task.options.map((o) => o.claim).find((c) => c.kind === 'wait-change' || c.kind === 'wait-rises');
    if (waitClaim && 'stationId' in waitClaim) {
      const sa = station(a, waitClaim.stationId);
      const sb = station(b, waitClaim.stationId);
      const diff = sa.meanWait - sb.meanWait;
      return `Mean wait at ${nameOf(project, sa.elementId)}: ${fmt(sa.meanWait)} ${a.timeUnit} in run A, ${fmt(sb.meanWait)} ${b.timeUnit} in run B, so ${fmt(Math.abs(diff))} ${a.timeUnit} ${diff >= 0 ? 'less' : 'more'}.`;
    }
    const busiest = a.stations.reduce((x, y) => (y.utilization > x.utilization ? y : x));
    const inB = b.stations.find((s) => s.elementId === busiest.elementId);
    const others = a.stations.filter((s) => s !== busiest).map((s) => `${nameOf(project, s.elementId)} stays at ${pct(s.utilization)}`);
    const noun = def.arrivals ?? 'arrivals';
    return `In run A the busiest station is ${nameOf(project, busiest.elementId)} at ${pct(busiest.utilization)} utilization${inB ? ` (in run B ${pct(inB.utilization)})` : ''}; ${others.join(', ')}. ${a.stations[0].arrived} ${noun} arrived in run A and ${b.stations[0].arrived} in run B. Queues grow quickly as utilization approaches 100%.`;
  }
  if (a.mode === 'monte-carlo-risk' && b.mode === 'monte-carlo-risk') {
    const u = a.params.unit;
    if (task.id === 'cmp-mean-loss') {
      return `Mean outage per term: ${fmt(a.summary.mean)} ${u} in run A, ${fmt(b.summary.mean)} ${u} in run B, so ${fmt(a.summary.mean - b.summary.mean)} ${u} less. The chance of any outage in a term falls from ${pct(a.summary.pAnyLoss)} to ${pct(b.summary.pAnyLoss)}.`;
    }
    const top = a.perElement.reduce((x, y) => (y.share > x.share ? y : x));
    const risk = a.params.risks.find((r) => r.elementId === top.elementId);
    const range = risk?.impact.kind === 'triangular' || risk?.impact.kind === 'uniform' ? `, outages of ${fmt(risk.impact.min)}–${fmt(risk.impact.max)} ${u}` : '';
    const qa = quantile(a, 0.95);
    const qb = quantile(b, 0.95);
    return `P95: ${fmt(qa)} ${u} in run A, ${fmt(qb)} ${u} in run B (${fmt(((qa - qb) / qa) * 100)}% lower). The bad terms are driven by ${nameOf(project, top.elementId)} (${pct(top.share)} of the mean loss in run A${range}), which the standby payment provider does not change.`;
  }
  return '';
}

export function checkComparison(task: ComparisonTask, optionId: string): Feedback {
  const def = comparisonDef(task.comparisonId);
  const { a, b } = comparisonRuns(def);
  const option = task.options.find((o) => o.id === optionId);
  if (!option) return { outcome: 'incorrect', title: 'Choose a statement', message: '' };
  const numbers = comparisonExplanation(task);
  if (comparisonClaimHolds(option.claim, a, b)) return { outcome: 'correct', title: 'Correct', message: numbers };
  return {
    outcome: 'incorrect',
    title: 'Not what the runs show',
    message: numbers,
    repair: 'Find the rows in the table that the statement is about, compare run A with run B, and check both the direction and the size of the change.',
  };
}
