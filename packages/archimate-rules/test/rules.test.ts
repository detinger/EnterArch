import { describe, expect, it } from 'vitest';
import { addElement, addRelationship, createProject, type Project } from '@enterarch/archimate-core';
import {
  allowedRelationships,
  buildMatrix,
  checkRelationship,
  connectFromOptions,
  explainExclusion,
  searchPalette,
  suggestions,
  validateProject,
} from '../src/index.ts';

const E = 'archimate-4' as const;

describe('rule engine (provisional patterns)', () => {
  it('permits core metamodel relationships and explains them', () => {
    const c = checkRelationship(E, 'business-actor', 'assignment', 'role');
    expect(c.allowed).toBe(true);
    expect(c.rules[0].id).toBe('A4-A04');
    expect(checkRelationship(E, 'process', 'realization', 'service').allowed).toBe(true);
    expect(checkRelationship(E, 'service', 'serving', 'process').allowed).toBe(true);
    expect(checkRelationship(E, 'process', 'access', 'data-object').allowed).toBe(true);
  });

  it('distinguishes direction and explains exclusions with alternatives', () => {
    expect(checkRelationship(E, 'data-object', 'access', 'process').allowed).toBe(false);
    const ex = explainExclusion(E, 'service', 'realization', 'process');
    expect(ex.reverseAllowed).toBe(true);
    expect(ex.reason).toMatch(/No ArchiMate 4 rule/);
  });

  it('encodes C260 public changes: realization to path, no service-to-service realization', () => {
    expect(checkRelationship(E, 'node', 'realization', 'path').allowed).toBe(true);
    expect(checkRelationship(E, 'path', 'aggregation', 'node').allowed).toBe(false);
    expect(checkRelationship(E, 'service', 'realization', 'service').allowed).toBe(false);
  });

  it('restricts specialization to the same type and allows association everywhere', () => {
    expect(checkRelationship(E, 'goal', 'specialization', 'goal').allowed).toBe(true);
    expect(checkRelationship(E, 'goal', 'specialization', 'outcome').allowed).toBe(false);
    expect(allowedRelationships(E, 'meaning', 'node')).toEqual(['association']);
  });

  it('flags composition as unresolved because sources conflict', () => {
    const c = checkRelationship(E, 'node', 'composition', 'node');
    expect(c.allowed).toBe(true);
    expect(c.status).toBe('provisional');
  });

  it('produces a full ordered-pair matrix (42 types + junction)', () => {
    const m = buildMatrix(E);
    expect(m.types).toHaveLength(43);
    expect(Object.keys(m.cells)).toHaveLength(43 * 43);
    expect(m.cells['process|service']).toContain('r');
  });

  it('ranks suggestions deterministically', () => {
    const a = suggestions(E, 'business-actor', 'from');
    const b = suggestions(E, 'business-actor', 'from');
    expect(a).toEqual(b);
    expect(a[0].basis).toBe('direct');
    expect(connectFromOptions(E, 'process').some((o) => o.relationship === 'realization')).toBe(true);
  });

  it('searches the palette by name, alias and meaning', () => {
    expect(searchPalette(E, 'process')[0].type.id).toBe('process');
    expect(searchPalette(E, 'api')[0].type.id).toBe('application-interface');
    expect(searchPalette(E, 'database').map((h) => h.type.id)).toContain('system-software');
  });
});

describe('validator', () => {
  function project(): Project {
    let p = createProject({ name: 'V' });
    p = addElement(p, { id: 'a', type: 'business-actor', name: 'Clerk' }).project;
    p = addElement(p, { id: 'p', type: 'process', name: 'Handle' }).project;
    p = addElement(p, { id: 'd', type: 'data-object', name: 'Claim' }).project;
    return p;
  }

  it('reports a disallowed relationship as an Error with concrete repairs', () => {
    let p = project();
    p = addRelationship(p, { id: 'bad', type: 'access', source: 'd', target: 'p' }).project;
    const d = validateProject(p).find((x) => x.code === 'E-REL-001');
    expect(d?.severity).toBe('error');
    expect(d?.repairs.map((r) => r.kind)).toContain('reverse-relationship');
  });

  it('checks relationships across junctions and type consistency', () => {
    let p = project();
    p = addElement(p, { id: 'j', type: 'junction', junctionType: 'and' }).project;
    p = addRelationship(p, { id: 'r1', type: 'assignment', source: 'p', target: 'j' }).project;
    p = addRelationship(p, { id: 'r2', type: 'assignment', source: 'j', target: 'd' }).project;
    const codes = validateProject(p).map((x) => x.code);
    expect(codes).toContain('E-JCT-002');
    p = addRelationship(p, { id: 'r3', type: 'serving', source: 'j', target: 'p' }).project;
    expect(validateProject(p).map((x) => x.code)).toContain('E-JCT-001');
  });

  it('reports dangling view occurrences', () => {
    const p = project();
    const broken: Project = { ...p, views: [{ ...p.views[0], nodes: [{ id: 'n', conceptId: 'ghost', x: 0, y: 0, w: 120, h: 55, variant: 'box', locked: false }] }] };
    expect(validateProject(broken).some((d) => d.code === 'E-VIEW-001')).toBe(true);
  });
});
