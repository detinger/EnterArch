import { parseProject, type Project } from '@hexarch/archimate-core';
import { LEGACY_BACKUP_FORMAT, LEGACY_DB_NAME, migrateLegacyProject, migrateLegacyRun } from './legacy.ts';

/**
 * Revisioned local project storage (PLAN.md 2.13).
 *
 * - Every save writes the revision snapshot and the project head in ONE IndexedDB
 *   transaction, so the head is always the last complete revision.
 * - Saves carry the revision the caller last saw; if another tab has written since, the
 *   save is refused (optimistic concurrency) instead of overwriting.
 * - Saves are announced on a BroadcastChannel so other tabs can warn early.
 * - Loading falls back to the newest stored revision that still parses.
 */

export const DB_NAME = 'hexarch';
export const DB_VERSION = 1;
export const REVISIONS_KEPT = 60;
export const BACKUP_FORMAT = 'hexarch-backup';
export const BACKUP_FORMAT_VERSION = 1;

export { RENAMED_IDS, migrateLegacySettings } from './legacy.ts';

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  edition: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  elementCount: number;
  relationshipCount: number;
  viewCount: number;
  lastViewId?: string;
}

interface ProjectRecord {
  id: string;
  head: unknown;
  summary: ProjectSummary;
}

interface RevisionRecord {
  projectId: string;
  revision: number;
  savedAt: string;
  checkpoint?: string;
  snapshot: unknown;
}

export interface StoredRun {
  id: string;
  projectId: string;
  [key: string]: unknown;
}

export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; reason: 'conflict'; storedRevision: number; message: string };

export interface LoadResult {
  project: Project;
  /** Set when the head failed validation and an older revision was recovered. */
  recoveredFrom?: { failedRevision: number; issues: string[] };
}

export interface RepositoryEvent {
  type: 'saved' | 'deleted';
  projectId: string;
  revision?: number;
  tabId: string;
}

function summarize(p: Project): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    edition: p.edition,
    revision: p.revision,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    elementCount: Object.keys(p.elements).length,
    relationshipCount: Object.keys(p.relationships).length,
    viewCount: p.views.length,
    lastViewId: p.workspace.lastViewId,
  };
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    tx.onerror = () => reject(tx.error);
  });
}

export class Repository {
  readonly tabId = Math.random().toString(36).slice(2);
  private channel: BroadcastChannel | null;
  private listeners = new Set<(e: RepositoryEvent) => void>();

  constructor(private db: IDBDatabase) {
    this.channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('hexarch-repository') : null;
    if (this.channel) {
      this.channel.onmessage = (msg: MessageEvent<RepositoryEvent>) => {
        if (msg.data?.tabId !== this.tabId) this.listeners.forEach((l) => l(msg.data));
      };
    }
  }

  /** Subscribe to saves/deletes made by OTHER tabs. */
  subscribe(listener: (e: RepositoryEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private announce(e: Omit<RepositoryEvent, 'tabId'>) {
    this.channel?.postMessage({ ...e, tabId: this.tabId });
  }

  async list(): Promise<ProjectSummary[]> {
    const tx = this.db.transaction('projects', 'readonly');
    const all = (await req(tx.objectStore('projects').getAll())) as ProjectRecord[];
    return all.map((r) => r.summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async load(id: string): Promise<LoadResult | undefined> {
    const tx = this.db.transaction(['projects', 'revisions'], 'readonly');
    const rec = (await req(tx.objectStore('projects').get(id))) as ProjectRecord | undefined;
    if (!rec) return undefined;
    const parsed = parseProject(rec.head);
    if (parsed.ok) return { project: parsed.project };
    // Recover the newest revision that still validates.
    const revs = (await req(tx.objectStore('revisions').index('projectId').getAll(id))) as RevisionRecord[];
    revs.sort((a, b) => b.revision - a.revision);
    for (const r of revs) {
      const p = parseProject(r.snapshot);
      if (p.ok) return { project: p.project, recoveredFrom: { failedRevision: rec.summary.revision, issues: parsed.issues } };
    }
    throw new Error(`Project ${id} could not be loaded: ${parsed.issues.slice(0, 3).join('; ')}`);
  }

  /**
   * Save the project as its current revision. `expectedRevision` is the stored revision
   * this tab last saw (null for a new project). Refuses on mismatch.
   */
  async save(project: Project, expectedRevision: number | null, opts: { checkpoint?: string } = {}): Promise<SaveResult> {
    const tx = this.db.transaction(['projects', 'revisions'], 'readwrite');
    const projects = tx.objectStore('projects');
    const revisions = tx.objectStore('revisions');
    const current = (await req(projects.get(project.id))) as ProjectRecord | undefined;
    const storedRevision = current?.summary.revision ?? null;
    if (storedRevision !== expectedRevision) {
      tx.abort();
      await done(tx).catch(() => undefined);
      return {
        ok: false,
        reason: 'conflict',
        storedRevision: storedRevision ?? -1,
        message:
          storedRevision === null
            ? 'The project no longer exists in local storage (it may have been deleted in another tab).'
            : `Another tab saved revision ${storedRevision} after this tab loaded revision ${expectedRevision}. Your changes were not written.`,
      };
    }
    const snapshot = structuredClone(project);
    const record: RevisionRecord = { projectId: project.id, revision: project.revision, savedAt: new Date().toISOString(), snapshot };
    if (opts.checkpoint) record.checkpoint = opts.checkpoint;
    revisions.put(record);
    projects.put({ id: project.id, head: snapshot, summary: summarize(project) } satisfies ProjectRecord);
    // Prune old non-checkpoint revisions.
    const keys = (await req(revisions.index('projectId').getAllKeys(project.id))) as [string, number][];
    if (keys.length > REVISIONS_KEPT) {
      const all = (await req(revisions.index('projectId').getAll(project.id))) as RevisionRecord[];
      const prunable = all.filter((r) => !r.checkpoint).sort((a, b) => a.revision - b.revision);
      for (const r of prunable.slice(0, keys.length - REVISIONS_KEPT)) revisions.delete([r.projectId, r.revision]);
    }
    await done(tx);
    this.announce({ type: 'saved', projectId: project.id, revision: project.revision });
    return { ok: true, revision: project.revision };
  }

  async delete(id: string): Promise<void> {
    const tx = this.db.transaction(['projects', 'revisions', 'runs'], 'readwrite');
    tx.objectStore('projects').delete(id);
    const revKeys = (await req(tx.objectStore('revisions').index('projectId').getAllKeys(id))) as IDBValidKey[];
    for (const k of revKeys) tx.objectStore('revisions').delete(k);
    const runKeys = (await req(tx.objectStore('runs').index('projectId').getAllKeys(id))) as IDBValidKey[];
    for (const k of runKeys) tx.objectStore('runs').delete(k);
    await done(tx);
    this.announce({ type: 'deleted', projectId: id });
  }

  async revisions(projectId: string): Promise<{ revision: number; savedAt: string; checkpoint?: string }[]> {
    const tx = this.db.transaction('revisions', 'readonly');
    const all = (await req(tx.objectStore('revisions').index('projectId').getAll(projectId))) as RevisionRecord[];
    return all.map((r) => ({ revision: r.revision, savedAt: r.savedAt, checkpoint: r.checkpoint })).sort((a, b) => b.revision - a.revision);
  }

  async loadRevision(projectId: string, revision: number): Promise<Project | undefined> {
    const tx = this.db.transaction('revisions', 'readonly');
    const r = (await req(tx.objectStore('revisions').get([projectId, revision]))) as RevisionRecord | undefined;
    if (!r) return undefined;
    const p = parseProject(r.snapshot);
    return p.ok ? p.project : undefined;
  }

  async saveRun(run: StoredRun): Promise<void> {
    const tx = this.db.transaction('runs', 'readwrite');
    tx.objectStore('runs').put(structuredClone(run));
    await done(tx);
  }

  async listRuns(projectId: string): Promise<StoredRun[]> {
    const tx = this.db.transaction('runs', 'readonly');
    const all = (await req(tx.objectStore('runs').index('projectId').getAll(projectId))) as StoredRun[];
    return all.sort((a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')));
  }

  async deleteRun(id: string): Promise<void> {
    const tx = this.db.transaction('runs', 'readwrite');
    tx.objectStore('runs').delete(id);
    await done(tx);
  }

  close(): void {
    this.channel?.close();
    this.db.close();
  }
}

interface StoredData {
  projects: ProjectRecord[];
  revisions: RevisionRecord[];
  runs: StoredRun[];
}

/**
 * Open the database only if it exists. Opening without a version creates a missing database,
 * so that upgrade is aborted, which leaves nothing behind.
 */
function openExisting(factory: IDBFactory, name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const open = factory.open(name);
    let missing = false;
    open.onupgradeneeded = (e) => {
      if (e.oldVersion === 0) {
        missing = true;
        open.transaction?.abort();
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = (e) => {
      if (missing) {
        e.preventDefault();
        resolve(null);
      } else reject(open.error);
    };
  });
}

/** Everything in a database from an earlier name, under the current identifiers. */
async function readLegacy(factory: IDBFactory, name: string): Promise<StoredData | null> {
  const db = await openExisting(factory, name);
  if (!db) return null;
  try {
    const all = async <T>(store: string): Promise<T[]> =>
      db.objectStoreNames.contains(store) ? ((await req(db.transaction(store, 'readonly').objectStore(store).getAll())) as T[]) : [];
    const projects = await all<ProjectRecord>('projects');
    const revisions = await all<RevisionRecord>('revisions');
    const runs = await all<StoredRun>('runs');
    return {
      projects: projects.map((r) => ({ ...r, head: migrateLegacyProject(r.head) })),
      revisions: revisions.map((r) => ({ ...r, snapshot: migrateLegacyProject(r.snapshot) })),
      runs: runs.map(migrateLegacyRun),
    };
  } finally {
    db.close();
  }
}

/**
 * Open (or create) the project database. When the default database does not exist yet, the
 * one used under the product's former name is copied into it inside the creating upgrade, so
 * the copy is all or nothing, and is then deleted. `legacyName: null` skips that.
 */
export async function openRepository(name = DB_NAME, factory: IDBFactory = globalThis.indexedDB, opts: { legacyName?: string | null } = {}): Promise<Repository> {
  if (!factory) throw new Error('IndexedDB is not available in this browser; projects cannot be stored locally.');
  const legacyName = opts.legacyName === undefined ? (name === DB_NAME ? LEGACY_DB_NAME : null) : opts.legacyName;
  let legacy: StoredData | null = null;
  if (legacyName) {
    const existing = await openExisting(factory, name);
    existing?.close();
    if (!existing) legacy = await readLegacy(factory, legacyName);
  }
  const open = factory.open(name, DB_VERSION);
  open.onupgradeneeded = (e) => {
    const db = open.result;
    if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('revisions')) {
      const s = db.createObjectStore('revisions', { keyPath: ['projectId', 'revision'] });
      s.createIndex('projectId', 'projectId');
    }
    if (!db.objectStoreNames.contains('runs')) {
      const s = db.createObjectStore('runs', { keyPath: 'id' });
      s.createIndex('projectId', 'projectId');
    }
    if (legacy && e.oldVersion === 0 && open.transaction) {
      const tx = open.transaction;
      for (const r of legacy.projects) tx.objectStore('projects').put(r);
      for (const r of legacy.revisions) tx.objectStore('revisions').put(r);
      for (const r of legacy.runs) tx.objectStore('runs').put(r);
    }
  };
  const db = await req(open);
  if (legacy && legacyName) {
    // Copied: remove the old database. If another tab still holds it open, deletion waits for it.
    const del = factory.deleteDatabase(legacyName);
    del.onerror = (ev) => ev.preventDefault();
  }
  return new Repository(db);
}

// ── Native backup / restore ───────────────────────────────────────────────

export interface Backup {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  exportedAt: string;
  project: Project;
  runs: StoredRun[];
}

export function exportBackup(project: Project, runs: StoredRun[] = []): string {
  const backup: Backup = { format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, exportedAt: new Date().toISOString(), project, runs };
  return JSON.stringify(backup, null, 2);
}

export type RestoreResult =
  | { ok: true; project: Project; runs: StoredRun[]; warnings: string[] }
  | { ok: false; issues: string[]; original: string };

/**
 * Parse a backup or a bare HEXarch project JSON. Unresolved references are reported as
 * warnings by the caller's validator; schema failures keep the original text for download.
 */
export function importBackup(text: string): RestoreResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { ok: false, issues: [`Not valid JSON: ${(e as Error).message}`], original: text };
  }
  const obj = data as Partial<Backup> & Record<string, unknown>;
  const warnings: string[] = [];
  let projectInput: unknown = data;
  let runs: StoredRun[] = [];
  const format: unknown = obj?.format;
  if (format === BACKUP_FORMAT || format === LEGACY_BACKUP_FORMAT) {
    if (obj.formatVersion !== BACKUP_FORMAT_VERSION) {
      return { ok: false, issues: [`Unsupported backup format version ${String(obj.formatVersion)}.`], original: text };
    }
    projectInput = obj.project;
    runs = Array.isArray(obj.runs) ? (obj.runs as StoredRun[]).map(migrateLegacyRun) : [];
  } else {
    warnings.push('File is a bare project, not a backup; no simulation runs were restored.');
  }
  const parsed = parseProject(migrateLegacyProject(projectInput));
  if (!parsed.ok) return { ok: false, issues: parsed.issues, original: text };
  return { ok: true, project: parsed.project, runs: runs.filter((r) => r && r.projectId === parsed.project.id), warnings };
}
