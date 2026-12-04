import {
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  addView,
  createProject,
  type Project,
} from '@enterarch/archimate-core';

export const NASTY = {
  script: '</script><script>alert(1)</script>',
  comment: '<!-- not a comment -->',
  cdata: ']]>',
  separators: 'line\u2028separator\u2029paragraph',
  ampersand: 'R&D <b>bold</b> "quoted" \'single\'',
  dollar: '$& $\' $` $1',
};

/**
 * Small valid project:
 *   Registrar (actor) –assignment→ Enrol student (process) –access→ Student record (object)
 *   Student portal (app) –serving→ Enrol student
 *   Data centre (facility) — in no view, no relationships (info/recommendation only)
 * Views: "Main" shows all four connected elements; "Applications" shows portal + process.
 */
export function fixtureProject(opts: { name?: string; documentation?: string; label?: string } = {}): Project {
  let p = createProject({ name: opts.name ?? 'Campus service outage', id: 'prj-fixture', now: '2026-12-04T09:00:00.000Z' });
  const mainId = p.views[0].id;
  p = { ...p, views: [{ ...p.views[0], name: 'Main' }] };
  const doc = opts.documentation ?? 'Handles enrolment.';
  p = addElement(p, { id: 'el-actor', type: 'business-actor', name: opts.label ?? 'Registrar', documentation: doc, properties: [{ key: 'owner', value: 'Registry' }] }).project;
  p = addElement(p, { id: 'el-process', type: 'process', name: 'Enrol student', documentation: `Process notes: ${doc}`, domainContext: 'business' }).project;
  p = addElement(p, { id: 'el-object', type: 'business-object', name: 'Student record' }).project;
  p = addElement(p, { id: 'el-app', type: 'application-component', name: 'Student portal', properties: [{ key: 'availability', value: '99.5', unit: '%' }] }).project;
  p = addElement(p, { id: 'el-dc', type: 'facility', name: 'Data centre' }).project;
  p = addRelationship(p, { id: 'rel-assign', type: 'assignment', source: 'el-actor', target: 'el-process', documentation: 'Registrar performs it.' }).project;
  p = addRelationship(p, { id: 'rel-access', type: 'access', source: 'el-process', target: 'el-object', accessMode: 'write' }).project;
  p = addRelationship(p, { id: 'rel-serve', type: 'serving', source: 'el-app', target: 'el-process', properties: [{ key: 'sla', value: 'gold' }] }).project;

  const place = (viewId: string, nodes: [string, string, number, number][]) => {
    for (const [occ, concept, x, y] of nodes) p = addNodeToView(p, viewId, { id: occ, conceptId: concept, x, y }).project;
  };
  place(mainId, [
    ['occ-actor', 'el-actor', 40, 40],
    ['occ-process', 'el-process', 240, 40],
    ['occ-object', 'el-object', 440, 40],
    ['occ-app', 'el-app', 240, 200],
  ]);
  p = addConnectionToView(p, mainId, { id: 'con-assign', relationshipId: 'rel-assign', sourceNodeId: 'occ-actor', targetNodeId: 'occ-process' }).project;
  p = addConnectionToView(p, mainId, { id: 'con-access', relationshipId: 'rel-access', sourceNodeId: 'occ-process', targetNodeId: 'occ-object' }).project;
  p = addConnectionToView(p, mainId, { id: 'con-serve', relationshipId: 'rel-serve', sourceNodeId: 'occ-app', targetNodeId: 'occ-process' }).project;

  p = addView(p, { id: 'view-apps', name: 'Applications' }).project;
  p = { ...p, views: p.views.map((v) => (v.id === 'view-apps' ? { ...v, documentation: 'Application landscape.' } : v)) };
  place('view-apps', [
    ['occ2-app', 'el-app', 40, 40],
    ['occ2-process', 'el-process', 240, 40],
  ]);
  p = addConnectionToView(p, 'view-apps', { id: 'con2-serve', relationshipId: 'rel-serve', sourceNodeId: 'occ2-app', targetNodeId: 'occ2-process' }).project;

  p = {
    ...p,
    description: 'Fixture project.',
    scenarios: [
      {
        id: 'sc-1',
        name: 'Portal outage',
        type: 'impact-propagation',
        parameters: { 'el-app': { failed: true }, 'el-actor': { weight: 2 } },
        createdAt: '2026-12-04T09:00:00.000Z',
      },
    ],
  };
  return p;
}

export const TEMPLATE =
  '<!doctype html><html><head><meta charset="utf-8"><title>__ENTERARCH_TITLE__</title>' +
  '<script type="application/json" id="enterarch-bundle">__ENTERARCH_BUNDLE__</script>' +
  '<script type="module">console.log("viewer")</script></head><body><div id="root"></div></body></html>';

export const BLOCK_OPEN = '<script type="application/json" id="enterarch-bundle">';

/** Extract the bundle block the way an HTML parser would: up to the first `</script`. */
export function extractBlock(html: string): string {
  const start = html.indexOf(BLOCK_OPEN);
  if (start === -1) throw new Error('bundle block missing');
  const from = start + BLOCK_OPEN.length;
  const end = html.toLowerCase().indexOf('</script', from);
  return html.slice(from, end);
}
