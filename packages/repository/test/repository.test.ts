import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { addElement, createProject, type Project } from '@hexarch/archimate-core';
import { exportBackup, importBackup, openRepository } from '../src/index.ts';

let n = 0;
const fresh = () => openRepository(`test-${n++}`);

function bump(p: Project, name: string): Project {
  const next = addElement(p, { type: 'business-actor', name }).project;
  return { ...next, revision: p.revision + 1 };
}

describe('repository', () => {
  it('saves, lists and loads a project', async () => {
    const repo = await fresh();
    const p = createProject({ name: 'Alpha' });
    expect(await repo.save(p, null)).toEqual({ ok: true, revision: 0 });
    const list = await repo.list();
    expect(list.map((s) => s.name)).toEqual(['Alpha']);
    const loaded = await repo.load(p.id);
    expect(loaded?.project.name).toBe('Alpha');
    repo.close();
  });

  it('refuses a save from a stale revision (concurrent tab)', async () => {
    const repo = await fresh();
    const p0 = createProject({ name: 'Beta' });
    await repo.save(p0, null);
    const p1 = bump(p0, 'Tab A');
    expect((await repo.save(p1, 0)).ok).toBe(true);
    // Tab B still believes revision 0 is stored.
    const stale = bump(p0, 'Tab B');
    const res = await repo.save(stale, 0);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.storedRevision).toBe(1);
    const loaded = await repo.load(p0.id);
    expect(Object.values(loaded!.project.elements).map((e) => e.name)).toEqual(['Tab A']);
    repo.close();
  });

  it('keeps revisions and recovers the last valid revision when the head is corrupt', async () => {
    const repo = await fresh();
    const p0 = createProject({ name: 'Gamma' });
    await repo.save(p0, null);
    const p1 = bump(p0, 'One');
    await repo.save(p1, 0, { checkpoint: 'before corruption' });
    expect((await repo.revisions(p0.id)).map((r) => r.revision)).toEqual([1, 0]);
    // Corrupt the head directly.
    const db = (repo as unknown as { db: IDBDatabase }).db;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({ id: p0.id, head: { broken: true }, summary: { ...p1, revision: 2 } });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const loaded = await repo.load(p0.id);
    expect(loaded?.recoveredFrom).toBeDefined();
    expect(loaded?.project.revision).toBe(1);
    repo.close();
  });

  it('round-trips a native backup and rejects malformed input with the original kept', () => {
    const p = bump(createProject({ name: 'Delta' }), 'X');
    const text = exportBackup(p, [{ id: 'run-1', projectId: p.id, startedAt: 'now' }]);
    const res = importBackup(text);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.project).toEqual(p);
      expect(res.runs).toHaveLength(1);
    }
    const bad = importBackup('{"format":"hexarch-backup","formatVersion":1,"project":{"name":1}}');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.original).toContain('hexarch-backup');
  });

  it('restores runs from a backup written under the former name (EnterArch)', () => {
    const p = bump(createProject({ name: 'Echo' }), 'Y');
    const legacy = exportBackup(p, [{ id: 'run-1', projectId: p.id, startedAt: 'now' }]).replace('"hexarch-backup"', '"enterarch-backup"');
    expect(legacy).toContain('"enterarch-backup"');
    const res = importBackup(legacy);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.project).toEqual(p);
      expect(res.runs).toHaveLength(1);
      expect(res.warnings).toEqual([]);
    }
  });
});
