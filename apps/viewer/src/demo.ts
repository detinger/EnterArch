import {
  NOTATION_REVISION,
  RULES_REVISION,
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  createProject,
  getEdition,
} from '@enterarch/archimate-core';
import type { PublishBundle } from '@enterarch/publisher/read';

/**
 * DEVELOPMENT ONLY: a tiny bundle for `npm run dev -w @enterarch/viewer`, used when the
 * page still holds the unreplaced template placeholder. Production builds drop this
 * module because its only caller sits behind `import.meta.env.DEV`.
 */
export function demoBundle(): PublishBundle {
  let p = createProject({ name: 'Viewer demo', id: 'prj-demo', now: '2026-12-04T00:00:00.000Z' });
  const view = p.views[0].id;
  p = addElement(p, { id: 'el-actor', type: 'business-actor', name: 'Student', documentation: 'Applies for courses.\n<b>Not bold</b>: text only.' }).project;
  p = addElement(p, { id: 'el-process', type: 'process', name: 'Enrol', domainContext: 'business', properties: [{ key: 'duration', value: '2', unit: 'h' }] }).project;
  p = addElement(p, { id: 'el-app', type: 'application-component', name: 'Student portal' }).project;
  p = addElement(p, { id: 'el-node', type: 'node', name: 'Campus cluster' }).project;
  p = addRelationship(p, { id: 'rel-1', type: 'assignment', source: 'el-actor', target: 'el-process' }).project;
  p = addRelationship(p, { id: 'rel-2', type: 'serving', source: 'el-app', target: 'el-process' }).project;
  p = addRelationship(p, { id: 'rel-3', type: 'serving', source: 'el-node', target: 'el-app', name: 'hosts' }).project;
  const at: [string, string, number, number][] = [['o1', 'el-actor', 40, 40], ['o2', 'el-process', 260, 40], ['o3', 'el-app', 260, 180], ['o4', 'el-node', 260, 320]];
  for (const [id, conceptId, x, y] of at) p = addNodeToView(p, view, { id, conceptId, x, y }).project;
  p = addConnectionToView(p, view, { relationshipId: 'rel-1', sourceNodeId: 'o1', targetNodeId: 'o2' }).project;
  p = addConnectionToView(p, view, { relationshipId: 'rel-2', sourceNodeId: 'o3', targetNodeId: 'o2' }).project;
  p = addConnectionToView(p, view, { relationshipId: 'rel-3', sourceNodeId: 'o4', targetNodeId: 'o3' }).project;
  const edition = getEdition('archimate-4');
  return {
    bundleSchemaVersion: 1,
    generator: { app: 'EnterArch', version: 'dev', rendererRevision: 'dev', notationRevision: NOTATION_REVISION, rulesRevision: RULES_REVISION, inventoryRevision: edition.revision },
    publishedAt: new Date().toISOString(),
    scope: 'full-model',
    snapshot: { projectId: p.id, projectName: p.name, revision: p.revision, hash: 'dev0000000000000', edition: p.edition, editionName: edition.name },
    prerelease: { notice: 'Development demo. Provisional ArchiMate 4 inventory and rules, unresolved notation; not a conformance claim.', incompleteScope: [edition.inventoryNote] },
    redactions: [],
    includes: { views: 1, elements: 4, relationships: 3, scenarios: 0, runs: 0 },
    project: p,
    runs: [],
  };
}
