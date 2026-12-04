import { describe, expect, it } from 'vitest';
import { demoBundle } from './demo.ts';
import { buildIndex, conceptName, searchConcepts } from './model-index.ts';

describe('viewer model index', () => {
  const project = demoBundle().project;
  const index = buildIndex(project);

  it('finds concepts by ID, name and type, best match first', () => {
    expect(searchConcepts(index, 'el-app').hits[0].id).toBe('el-app');
    expect(searchConcepts(index, 'portal').hits.map((h) => h.id)).toEqual(['el-app']);
    expect(searchConcepts(index, 'serving').hits.map((h) => h.id).sort()).toEqual(['rel-2', 'rel-3']);
    expect(searchConcepts(index, 'business actor student').hits.map((h) => h.id)).toEqual(['el-actor']);
    expect(searchConcepts(index, '   ').total).toBe(0);
    expect(searchConcepts(index, 'nothing-like-this').total).toBe(0);
  });

  it('indexes occurrences and incident relationships', () => {
    const viewId = project.views[0].id;
    expect(index.viewsByConcept.get('el-process')).toEqual([viewId]);
    expect(index.viewsByConcept.get('rel-3')).toEqual([viewId]);
    expect(index.incoming.get('el-process')?.map((r) => r.id).sort()).toEqual(['rel-1', 'rel-2']);
    expect(index.outgoing.get('el-node')?.map((r) => r.id)).toEqual(['rel-3']);
  });

  it('names unnamed relationships by type', () => {
    expect(conceptName(project, 'rel-1')).toBe('Assignment relationship');
    expect(conceptName(project, 'rel-3')).toBe('hosts');
  });
});
