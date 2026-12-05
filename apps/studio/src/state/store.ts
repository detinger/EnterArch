import { create } from 'zustand';
import {
  canRedo,
  canUndo,
  commit as commitTx,
  createProject as newProject,
  duplicateProject,
  initHistory,
  redo as redoTx,
  undo as undoTx,
  type HistoryState,
  type Project,
} from '@enterarch/archimate-core';
import { validateProject } from '@enterarch/archimate-rules';
import { openRepository, type ProjectSummary, type Repository, type StoredRun } from '@enterarch/repository';
import { applyTheme, type ThemePreference } from '@enterarch/ui';

export type SaveState = 'saved' | 'pending' | 'saving' | 'conflict' | 'error';
export type ToastKind = 'info' | 'success' | 'warning' | 'error';
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: { label: string; run: () => void };
}

export interface Selection {
  conceptIds: string[];
  /** Which surface made the selection (modeler, explorer, analysis…), for scroll-into-view decisions. */
  source: string;
}

interface StudioState {
  repo: Repository | null;
  repoError?: string;
  projects: ProjectSummary[];
  history: HistoryState | null;
  savedRevision: number | null;
  saveState: SaveState;
  saveMessage?: string;
  recoveredNotice?: string;
  selection: Selection;
  activeViewId?: string;
  toasts: Toast[];
  themePref: ThemePreference;
  theme: 'light' | 'dark';
  runs: StoredRun[];
  /** Element type of the occurrence a connection drag started from (for endpoint cues). */
  connectingFromType: string | null;

  init(): Promise<void>;
  refreshProjects(): Promise<void>;
  openProject(id: string): Promise<boolean>;
  createProject(name: string, description?: string): Promise<string>;
  adoptProject(project: Project, runs?: StoredRun[], opts?: { asCopy?: boolean }): Promise<string>;
  deleteProject(id: string): Promise<void>;
  /** Factory reset: delete every project, revision and run, and clear saved progress and settings. */
  resetAll(): Promise<void>;
  closeProject(): void;
  commit(label: string, tx: (p: Project) => Project, opts?: { silent?: boolean }): boolean;
  undo(): void;
  redo(): void;
  select(conceptIds: string[], source: string): void;
  setActiveView(id: string | undefined): void;
  /** Workspace preferences: saved with the project, but not undoable edits. */
  setWorkspace(patch: Partial<Project['workspace']>): void;
  toast(message: string, kind?: ToastKind, action?: Toast['action']): void;
  dismissToast(id: number): void;
  setThemePref(pref: ThemePreference): void;
  saveNow(): Promise<void>;
  reloadFromStorage(): Promise<void>;
  saveAsCopy(): Promise<void>;
  addRun(run: StoredRun): Promise<void>;
  deleteRun(id: string): Promise<void>;
  setConnectingFrom(type: string | null): void;
}

let toastSeq = 1;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const SAVE_DELAY_MS = 600;

function readThemePref(): ThemePreference {
  try {
    const v = localStorage.getItem('enterarch.theme');
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Error-level diagnostic ids, used to refuse commits that would introduce new Errors. */
function errorIds(p: Project): Set<string> {
  return new Set(validateProject(p).filter((d) => d.severity === 'error').map((d) => d.id));
}

export const useStudio = create<StudioState>((set, get) => {
  const scheduleSave = () => {
    set({ saveState: 'pending' });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void get().saveNow(), SAVE_DELAY_MS);
  };

  return {
    repo: null,
    projects: [],
    history: null,
    savedRevision: null,
    saveState: 'saved',
    selection: { conceptIds: [], source: 'init' },
    toasts: [],
    themePref: readThemePref(),
    theme: 'light',
    runs: [],
    connectingFromType: null,

    async init() {
      set({ theme: applyTheme(get().themePref) });
      if (typeof matchMedia === 'function') {
        matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
          if (get().themePref === 'system') set({ theme: applyTheme('system') });
        });
      }
      try {
        const repo = await openRepository();
        repo.subscribe((e) => {
          const open = get().history?.present;
          if (!open || e.projectId !== open.id) {
            void get().refreshProjects();
            return;
          }
          if (e.type === 'deleted' || e.revision !== get().savedRevision) {
            set({
              saveState: 'conflict',
              saveMessage:
                e.type === 'deleted'
                  ? 'This project was deleted in another tab. Save a copy to keep your work.'
                  : `Another tab saved revision ${e.revision} of this project. Reload it or save your version as a copy.`,
            });
          }
        });
        set({ repo });
        await get().refreshProjects();
        // Reopen the project this browser had open last, at its last view (PLAN.md 1.3).
        const last = readLastProject();
        if (last && !get().history && get().projects.some((p) => p.id === last)) await get().openProject(last);
      } catch (err) {
        set({ repoError: (err as Error).message });
      }
      window.addEventListener('beforeunload', (ev) => {
        const s = get().saveState;
        if (s === 'pending' || s === 'saving') {
          void get().saveNow();
          ev.preventDefault();
        }
      });
    },

    async refreshProjects() {
      const repo = get().repo;
      if (repo) set({ projects: await repo.list() });
    },

    async openProject(id) {
      const { repo, history } = get();
      if (history?.present.id === id) return true;
      if (!repo) return false;
      if (get().saveState === 'pending') await get().saveNow();
      const res = await repo.load(id);
      if (!res) return false;
      const runs = await repo.listRuns(id);
      const p = res.project;
      set({
        history: initHistory(p),
        savedRevision: res.recoveredFrom ? res.recoveredFrom.failedRevision : p.revision,
        saveState: 'saved',
        saveMessage: undefined,
        recoveredNotice: res.recoveredFrom
          ? `The latest saved state failed validation (${res.recoveredFrom.issues[0] ?? 'unknown issue'}). Revision ${p.revision} was recovered.`
          : undefined,
        activeViewId: p.workspace.lastViewId && p.views.some((v) => v.id === p.workspace.lastViewId) ? p.workspace.lastViewId : p.views[0]?.id,
        selection: { conceptIds: [], source: 'open' },
        runs,
      });
      if (res.recoveredFrom) {
        // Persist the recovered revision as the new head on top of the failed one.
        set((s) => ({ history: s.history && { ...s.history, present: { ...s.history.present, revision: res.recoveredFrom!.failedRevision + 1 } } }));
        scheduleSave();
      }
      return true;
    },

    async createProject(name, description) {
      const p = newProject({ name, description });
      return get().adoptProject(p);
    },

    async adoptProject(project, runs = [], opts = {}) {
      const repo = get().repo;
      if (!repo) throw new Error(get().repoError ?? 'Local storage is not available.');
      const p = opts.asCopy ? duplicateProject(project, project.name) : project;
      const existing = await repo.load(p.id).catch(() => undefined);
      const toSave = existing ? duplicateProject(p, `${p.name} (copy)`) : p;
      const res = await repo.save(toSave, null);
      if (!res.ok) throw new Error(res.message);
      for (const r of runs) await repo.saveRun({ ...r, projectId: toSave.id });
      await get().refreshProjects();
      await get().openProject(toSave.id);
      return toSave.id;
    },

    async deleteProject(id) {
      const repo = get().repo;
      if (!repo) return;
      await repo.delete(id);
      if (get().history?.present.id === id) get().closeProject();
      await get().refreshProjects();
    },

    async resetAll() {
      const repo = get().repo;
      get().closeProject();
      if (repo) for (const p of await repo.list()) await repo.delete(p.id);
      // Clear saved progress and per-project settings (lessons, publish presets, last project);
      // appearance preferences (theme, sidebar, modeler widths) are left alone.
      try {
        for (const k of Object.keys(localStorage)) {
          if (k === LAST_PROJECT_KEY || k === 'enterarch.learn.completed' || k.startsWith('enterarch.publish.')) localStorage.removeItem(k);
        }
      } catch {
        /* storage may be unavailable */
      }
      set({ projects: [] });
    },

    closeProject() {
      clearTimeout(saveTimer);
      set({ history: null, savedRevision: null, saveState: 'saved', selection: { conceptIds: [], source: 'close' }, activeViewId: undefined, runs: [] });
    },

    commit(label, tx, opts = {}) {
      const h = get().history;
      if (!h) return false;
      if (get().saveState === 'conflict') {
        get().toast('Edits are paused: resolve the storage conflict first (reload or save a copy).', 'warning');
        return false;
      }
      let next: HistoryState;
      try {
        next = commitTx(h, label, tx);
      } catch (err) {
        get().toast(`${label} was not applied: ${(err as Error).message}`, 'error');
        return false;
      }
      if (next === h) return false;
      const semanticChange = next.present.elements !== h.present.elements || next.present.relationships !== h.present.relationships;
      if (semanticChange) {
        const before = errorIds(h.present);
        const introduced = [...errorIds(next.present)].filter((id) => !before.has(id));
        if (introduced.length > 0) {
          const d = validateProject(next.present).find((x) => introduced.includes(x.id));
          get().toast(`${label} was refused: ${d?.message ?? 'it would make the model invalid.'}`, 'error');
          return false;
        }
      }
      set({ history: next });
      scheduleSave();
      if (!opts.silent && label) set({ saveMessage: undefined });
      return true;
    },

    undo() {
      const h = get().history;
      if (!h || !canUndo(h) || get().saveState === 'conflict') return;
      const label = h.past.at(-1)?.label;
      set({ history: undoTx(h) });
      scheduleSave();
      get().toast(`Undid: ${label}`, 'info');
    },

    redo() {
      const h = get().history;
      if (!h || !canRedo(h) || get().saveState === 'conflict') return;
      const label = h.future[0]?.label;
      set({ history: redoTx(h) });
      scheduleSave();
      get().toast(`Redid: ${label}`, 'info');
    },

    select(conceptIds, source) {
      const cur = get().selection;
      if (cur.source === source && cur.conceptIds.length === conceptIds.length && cur.conceptIds.every((id, i) => id === conceptIds[i])) return;
      set({ selection: { conceptIds, source } });
    },

    setActiveView(id) {
      set({ activeViewId: id });
      const h = get().history;
      if (h && id && h.present.workspace.lastViewId !== id) get().setWorkspace({ lastViewId: id });
    },

    setWorkspace(patch) {
      const h = get().history;
      if (!h) return;
      const present = { ...h.present, workspace: { ...h.present.workspace, ...patch } };
      if (get().saveState === 'conflict') {
        set({ history: { ...h, present } });
        return;
      }
      set({ history: { ...h, present: { ...present, revision: present.revision + 1 } } });
      scheduleSave();
    },

    toast(message, kind = 'info', action) {
      const id = toastSeq++;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message, action }] }));
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500);
    },

    dismissToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    setThemePref(pref) {
      try {
        localStorage.setItem('enterarch.theme', pref);
      } catch {
        /* storage unavailable */
      }
      set({ themePref: pref, theme: applyTheme(pref) });
    },

    async saveNow() {
      clearTimeout(saveTimer);
      const { repo, history, savedRevision, saveState } = get();
      if (!repo || !history || saveState === 'conflict') return;
      const project = history.present;
      if (project.revision === savedRevision) {
        set({ saveState: 'saved' });
        return;
      }
      set({ saveState: 'saving' });
      try {
        const res = await repo.save(project, savedRevision);
        if (!res.ok) {
          set({ saveState: 'conflict', saveMessage: res.message });
          return;
        }
        set({ savedRevision: res.revision });
        const latest = get().history?.present;
        if (latest && latest.id === project.id && latest.revision !== res.revision) scheduleSave();
        else set({ saveState: 'saved' });
        void get().refreshProjects();
      } catch (err) {
        set({ saveState: 'error', saveMessage: `Saving failed: ${(err as Error).message}. Your last complete revision is still stored.` });
      }
    },

    async reloadFromStorage() {
      const id = get().history?.present.id;
      if (!id) return;
      set({ history: null, saveState: 'saved', saveMessage: undefined });
      const ok = await get().openProject(id);
      if (!ok) {
        get().closeProject();
        get().toast('The project is no longer in local storage.', 'warning');
      }
    },

    async saveAsCopy() {
      const p = get().history?.present;
      if (!p) return;
      const copy = duplicateProject(p, `${p.name} (my copy)`);
      set({ history: null, saveState: 'saved', saveMessage: undefined });
      await get().adoptProject(copy, get().runs);
      get().toast(`Saved your version as “${copy.name}”.`, 'success');
    },

    async addRun(run) {
      const repo = get().repo;
      if (repo) await repo.saveRun(run);
      set((s) => ({ runs: [run, ...s.runs.filter((r) => r.id !== run.id)] }));
    },

    async deleteRun(id) {
      const repo = get().repo;
      if (repo) await repo.deleteRun(id);
      set((s) => ({ runs: s.runs.filter((r) => r.id !== id) }));
    },

    setConnectingFrom(type) {
      set({ connectingFromType: type });
    },
  };
});

/** Convenience selectors. */
export const useProject = () => useStudio((s) => s.history?.present ?? null);
export const useActiveView = () =>
  useStudio((s) => {
    const p = s.history?.present;
    if (!p) return null;
    return p.views.find((v) => v.id === s.activeViewId) ?? p.views[0] ?? null;
  });

const LAST_PROJECT_KEY = 'enterarch.lastProject';

function readLastProject(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

useStudio.subscribe((s, prev) => {
  const id = s.history?.present.id;
  if (id === prev.history?.present.id) return;
  try {
    if (id) localStorage.setItem(LAST_PROJECT_KEY, id);
    else localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    /* storage unavailable: nothing to remember */
  }
});
