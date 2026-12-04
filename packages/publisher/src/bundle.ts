import {
  NOTATION_REVISION,
  ProjectSchema,
  getEdition,
  isEditionSupported,
  parseProject,
  snapshotHash,
  type EditionDef,
  type Project,
} from '@enterarch/archimate-core';
import { RULES_PACKAGE, validateProject } from '@enterarch/archimate-rules';
import { BUNDLE_PLACEHOLDER, TITLE_PLACEHOLDER, escapeHtml, escapeJsonForHtml } from './html.ts';
import { scopeProject } from './scope.ts';
import { BUNDLE_SCHEMA_VERSION, type PublishBundle, type PublishOptions } from './types.ts';

/**
 * Renderer revision recorded in bundles. @enterarch/archimate-renderer does not export a
 * revision constant yet; bump this whenever renderer geometry or primitives change.
 */
export const RENDERER_REVISION = 'renderer-0.1.0-unresolved.1';

export const PRERELEASE_NOTICE =
  'Pre-release build. This file uses EnterArch’s provisional ArchiMate 4 element inventory and relationship rules and unresolved placeholder notation. ' +
  'None of them has been reviewed against the licensed C260 specification. This publication is not a conformance claim.';

function count<T>(items: T[], pred: (t: T) => boolean): number {
  return items.reduce((n, t) => n + (pred(t) ? 1 : 0), 0);
}

/** Plain statement of incomplete scope, computed from the edition records (PLAN.md 4.4 item 5). */
export function incompleteScope(edition: EditionDef): string[] {
  const els = edition.elementTypes;
  const rels = edition.relationshipTypes;
  const unresolvedRels = rels.filter((r) => r.status === 'unresolved').map((r) => r.name);
  return [
    `Element inventory ${edition.revision}: ${els.length} element types — ${count(els, (t) => t.status === 'provisional')} provisional, ` +
      `${count(els, (t) => t.status === 'unresolved')} unresolved, ${count(els, (t) => t.status === 'reviewed')} reviewed against ${edition.document}.`,
    `Relationship types: ${rels.length} — ${count(rels, (r) => r.status === 'reviewed')} reviewed` +
      (unresolvedRels.length ? `; unresolved: ${unresolvedRels.join(', ')}.` : '.'),
    `Relationship rules ${RULES_PACKAGE.revision} (${RULES_PACKAGE.status}): ${RULES_PACKAGE.basis}`,
    `Notation ${NOTATION_REVISION}: placeholder geometry in the style of C226 notation, not traced from ${edition.document} figures. Shapes, glyphs and line ends may differ from the standard.`,
    `Junctions (${edition.junction.status}): ${edition.junction.note}`,
    'Colours are an EnterArch application choice and are not treated as normative notation.',
  ];
}

function generator(project: Project, appVersion: string): PublishBundle['generator'] {
  return {
    app: 'EnterArch',
    version: appVersion,
    rendererRevision: RENDERER_REVISION,
    notationRevision: NOTATION_REVISION,
    rulesRevision: RULES_PACKAGE.revision,
    inventoryRevision: isEditionSupported(project.edition) ? getEdition(project.edition).revision : project.inventoryRevision,
  };
}

function editionName(project: Project): string {
  return isEditionSupported(project.edition) ? getEdition(project.edition).name : project.edition;
}

/**
 * Validate, scope, redact and re-validate a project into a publish bundle. Refuses when
 * the source or the scoped project has any Error diagnostic or fails the schema.
 */
export async function buildBundle(
  project: Project,
  options: PublishOptions,
  now?: string,
): Promise<{ ok: true; bundle: PublishBundle } | { ok: false; errors: string[] }> {
  const parsed = parseProject(project);
  if (!parsed.ok) return { ok: false, errors: parsed.issues.map((i) => `Schema: ${i}`) };
  const source = parsed.project;

  const sourceErrors = validateProject(source).filter((d) => d.severity === 'error');
  if (sourceErrors.length) {
    return { ok: false, errors: sourceErrors.map((d) => `${d.code} ${d.title}: ${d.message}`) };
  }

  const scoped = scopeProject(source, options);
  if (scoped.errors.length) return { ok: false, errors: scoped.errors };

  const reparsed = ProjectSchema.safeParse(scoped.project);
  if (!reparsed.success) {
    return { ok: false, errors: reparsed.error.issues.map((i) => `Scoped project schema: ${i.path.join('.') || '(root)'}: ${i.message}`) };
  }
  const scopedErrors = validateProject(reparsed.data).filter((d) => d.severity === 'error');
  if (scopedErrors.length) {
    return { ok: false, errors: scopedErrors.map((d) => `After scoping, ${d.code} ${d.title}: ${d.message}`) };
  }

  const bundle: PublishBundle = {
    bundleSchemaVersion: BUNDLE_SCHEMA_VERSION,
    generator: generator(source, options.appVersion),
    publishedAt: now ?? new Date().toISOString(),
    scope: options.scope,
    snapshot: {
      projectId: source.id,
      projectName: source.name,
      revision: source.revision,
      hash: await snapshotHash(source),
      edition: source.edition,
      editionName: editionName(source),
    },
    prerelease: { notice: PRERELEASE_NOTICE, incompleteScope: incompleteScope(getEdition(source.edition)) },
    redactions: scoped.redactions,
    includes: scoped.includes,
    project: reparsed.data,
    runs: scoped.runs,
  };
  return { ok: true, bundle };
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/**
 * What a publish with these options would include, for the Publish dialog. Does not
 * validate; buildBundle reports refusals. `estimatedBytes(templateBytes)` estimates the
 * final file size from the size of the viewer template.
 */
export function previewManifest(
  project: Project,
  options: PublishOptions,
): {
  views: { id: string; name: string }[];
  elements: number;
  relationships: number;
  scenarios: number;
  runs: number;
  redactions: string[];
  estimatedBytes: (templateBytes: number) => number;
} {
  const scoped = scopeProject(project, options);
  let payloadBytes: number | undefined;
  const payload = (): number => {
    if (payloadBytes === undefined) {
      const draft: PublishBundle = {
        bundleSchemaVersion: BUNDLE_SCHEMA_VERSION,
        generator: generator(project, options.appVersion),
        publishedAt: new Date(0).toISOString(),
        scope: options.scope,
        snapshot: {
          projectId: project.id,
          projectName: project.name,
          revision: project.revision,
          hash: '0'.repeat(64),
          edition: project.edition,
          editionName: editionName(project),
        },
        prerelease: { notice: PRERELEASE_NOTICE, incompleteScope: isEditionSupported(project.edition) ? incompleteScope(getEdition(project.edition)) : [] },
        redactions: scoped.redactions,
        includes: scoped.includes,
        project: scoped.project,
        runs: scoped.runs,
      };
      payloadBytes =
        utf8Length(escapeJsonForHtml(JSON.stringify(draft))) +
        utf8Length(escapeHtml(project.name)) -
        BUNDLE_PLACEHOLDER.length -
        TITLE_PLACEHOLDER.length;
    }
    return payloadBytes;
  };
  return {
    views: scoped.project.views.map((v) => ({ id: v.id, name: v.name })),
    elements: scoped.includes.elements,
    relationships: scoped.includes.relationships,
    scenarios: scoped.includes.scenarios,
    runs: scoped.includes.runs,
    redactions: scoped.redactions,
    estimatedBytes: (templateBytes: number) => Math.max(0, templateBytes) + payload(),
  };
}
