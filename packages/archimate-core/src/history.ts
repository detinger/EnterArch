import type { Project } from './model.ts';
import { nowIso } from './ops.ts';

/**
 * Transactional edit history. A transaction is a pure function from Project to Project.
 * Graph and view changes made by one user action are committed as one entry, so a
 * single undo reverses both (PLAN.md 2.1). Entries hold immutable snapshots with
 * structural sharing, so memory grows with the changed records only.
 */

export interface HistoryEntry {
  label: string;
  before: Project;
  after: Project;
  at: string;
}

export interface HistoryState {
  present: Project;
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const HISTORY_LIMIT = 200;

export function initHistory(project: Project): HistoryState {
  return { present: project, past: [], future: [] };
}

/**
 * Apply a transaction. If it throws, the state is unchanged (no partial objects).
 * If it returns the same object, nothing is recorded.
 */
export function commit(state: HistoryState, label: string, tx: (p: Project) => Project): HistoryState {
  const before = state.present;
  const changed = tx(before);
  if (changed === before) return state;
  const at = nowIso();
  const after: Project = { ...changed, revision: before.revision + 1, updatedAt: at };
  const past = [...state.past, { label, before, after, at }];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { present: after, past, future: [] };
}

export function undo(state: HistoryState): HistoryState {
  const entry = state.past.at(-1);
  if (!entry) return state;
  const at = nowIso();
  // Revision keeps increasing so persistence never reuses a revision number.
  const present: Project = { ...entry.before, revision: state.present.revision + 1, updatedAt: at };
  return { present, past: state.past.slice(0, -1), future: [entry, ...state.future] };
}

export function redo(state: HistoryState): HistoryState {
  const [entry, ...rest] = state.future;
  if (!entry) return state;
  const at = nowIso();
  const present: Project = { ...entry.after, revision: state.present.revision + 1, updatedAt: at };
  return { present, past: [...state.past, entry], future: rest };
}

export function canUndo(state: HistoryState): boolean {
  return state.past.length > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.future.length > 0;
}
