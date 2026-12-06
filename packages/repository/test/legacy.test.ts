import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { addView, createProject, type Project } from '@hexarch/archimate-core';
import { BACKUP_FORMAT, exportBackup, importBackup, openRepository } from '../src/index.ts';
import {
  FORMER_NAME,
  LEGACY_BACKUP_FORMAT,
  LEGACY_GENERATED_DOC,
  LEGACY_SETTINGS_PREFIX,
  LEGACY_VIEWPOINT_PREFIX,
  RENAMED_IDS,
  migrateLegacyProject,
  migrateLegacyRun,
  migrateLegacySettings,
} from '../src/legacy.ts';

/** Former identifier → current one, by what it names. */
const id = (current: string): string => [...RENAMED_IDS].find(([, now]) => now === current)![0];
const OLD_IMPACT = id('hexarch-impact-v1');
const OLD_ENGINE = id('hexarch-risk-engine/0.1.0');

/** A project as the product saved it under its former name: a view made from a generated view, a focus query on a policy. */
function legacyProject(name: string): Project {
  const base = createProject({ name });
  const { project } = addView(base, { name: 'Impact copy', viewpoint: `${LEGACY_VIEWPOINT_PREFIX}impact-tree` });
  const views = project.views.map((v) => (v.name === 'Impact copy' ? { ...v, documentation: `${LEGACY_GENERATED_DOC} “Impact tree”. Later model changes are not applied to this copy.` } : v));
  return {
    ...project,
    views,
    generatedViews: [
      {
        id: 'gv-1',
        name: `Impact tree (written by a ${FORMER_NAME} fan)`,
        documentation: '',
        query: { focus: { elementIds: ['x'], direction: 'downstream', depth: 2, policyId: OLD_IMPACT } },
        layout: { kind: 'tree' },
      } as unknown as Project['generatedViews'][number],
    ],
  };
}

const legacyRun = (projectId: string) => ({
  id: 'run-1',
  projectId,
  startedAt: '2026-12-01T00:00:00.000Z',
  engineVersion: OLD_ENGINE,
  scenarioName: `${FORMER_NAME} outage`,
  params: { dependence: { kind: 'propagate', policyId: OLD_IMPACT, maxDepth: 3 } },
  conventions: [`Dependence: propagate under “Impact (${FORMER_NAME} convention v1)”.`],
});

function memoryStorage(entries: Record<string, string>): Storage {
  const m = new Map(Object.entries(entries));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
  };
}

describe('data saved under the former product name', () => {
  it('renames identifiers and generated texts in a project, and leaves user text alone', () => {
    const p = migrateLegacyProject(legacyProject('Legacy')) as Project;
    const view = p.views.find((v) => v.name === 'Impact copy')!;
    expect(view.viewpoint).toBe('hexarch:impact-tree');
    expect(view.documentation.startsWith('Created from the HEXarch generated view “Impact tree”.')).toBe(true);
    expect(p.generatedViews[0].query.focus?.policyId).toBe('hexarch-impact-v1');
    expect(p.generatedViews[0].name).toContain(FORMER_NAME);
  });

  it('renames identifiers and conventions in a run record, and leaves user text alone', () => {
    const r = migrateLegacyRun(legacyRun('p-1'));
    expect(r.engineVersion).toBe('hexarch-risk-engine/0.1.0');
    expect(r.params.dependence.policyId).toBe('hexarch-impact-v1');
    expect(r.conventions).toEqual(['Dependence: propagate under “Impact (HEXarch convention v1)”.']);
    expect(r.scenarioName).toBe(`${FORMER_NAME} outage`);
  });

  it('copies the former database into the new one, once, and deletes it', async () => {
    const legacyName = `legacy-${Math.random().toString(36).slice(2)}`;
    const newName = `current-${Math.random().toString(36).slice(2)}`;
    const old = await openRepository(legacyName, indexedDB, { legacyName: null });
    const p = legacyProject('Carried over');
    expect(await old.save(p, null)).toEqual({ ok: true, revision: 0 });
    await old.saveRun(legacyRun(p.id));
    old.close();

    const repo = await openRepository(newName, indexedDB, { legacyName });
    expect((await repo.list()).map((s) => s.name)).toEqual(['Carried over']);
    const loaded = (await repo.load(p.id))!.project;
    expect(loaded.generatedViews[0].query.focus?.policyId).toBe('hexarch-impact-v1');
    expect((await repo.loadRevision(p.id, 0))!.views.some((v) => v.viewpoint === 'hexarch:impact-tree')).toBe(true);
    const [run] = await repo.listRuns(p.id);
    expect(run.engineVersion).toBe('hexarch-risk-engine/0.1.0');

    await repo.delete(p.id);
    repo.close();
    await new Promise((r) => setTimeout(r, 10));
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(legacyName);

    // Once the new database exists, a former one is never copied again (a deleted project stays deleted).
    const stale = await openRepository(legacyName, indexedDB, { legacyName: null });
    await stale.save(legacyProject('Stale'), null);
    stale.close();
    const again = await openRepository(newName, indexedDB, { legacyName });
    expect(await again.list()).toEqual([]);
    again.close();
  });

  it('opens normally when there is no former database, without creating one', async () => {
    const legacyName = `absent-${Math.random().toString(36).slice(2)}`;
    const repo = await openRepository(`fresh-${Math.random().toString(36).slice(2)}`, indexedDB, { legacyName });
    expect(await repo.list()).toEqual([]);
    repo.close();
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(legacyName);
  });

  it('imports a backup written under the former name, with its runs, under the current identifiers', () => {
    const p = legacyProject('Backed up');
    const text = exportBackup(p, [legacyRun(p.id)]).replace(`"${BACKUP_FORMAT}"`, `"${LEGACY_BACKUP_FORMAT}"`);
    expect(text).toContain(LEGACY_BACKUP_FORMAT);
    const res = importBackup(text);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings).toEqual([]);
      expect(res.project.generatedViews[0].query.focus?.policyId).toBe('hexarch-impact-v1');
      expect(res.runs).toHaveLength(1);
      expect(res.runs[0].engineVersion).toBe('hexarch-risk-engine/0.1.0');
    }
  });

  it('moves Studio settings to the current names; a setting already saved under the new name wins', () => {
    const storage = memoryStorage({
      [`${LEGACY_SETTINGS_PREFIX}theme`]: 'dark',
      [`${LEGACY_SETTINGS_PREFIX}learn.completed`]: '["notation"]',
      [`${LEGACY_SETTINGS_PREFIX}sidebar`]: 'collapsed',
      'hexarch.sidebar': 'expanded',
      unrelated: 'kept',
    });
    migrateLegacySettings(storage);
    const all = Object.fromEntries(Array.from({ length: storage.length }, (_, i) => storage.key(i)!).map((k) => [k, storage.getItem(k)]));
    expect(all).toEqual({ 'hexarch.theme': 'dark', 'hexarch.learn.completed': '["notation"]', 'hexarch.sidebar': 'expanded', unrelated: 'kept' });
  });
});
