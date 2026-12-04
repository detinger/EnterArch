/// <reference lib="webworker" />
import type { Project } from '@enterarch/archimate-core';
import { createRun, type RunRecord, type ScenarioSpec } from '@enterarch/simulation';

/**
 * Scenario job runner (PLAN.md 2.6, 3.2). Runs any mode's engine on an immutable snapshot in a
 * worker, reports progress between chunks and honours cancellation.
 */
export type WorkerStart = { type: 'start'; project: Project; spec: ScenarioSpec; scenarioName: string; modelHash: string };
export type WorkerCancel = { type: 'cancel' };
export type WorkerProgress = { type: 'progress'; processed: number; total?: number; time?: number };
export type WorkerDone = { type: 'done'; run: RunRecord };
export type WorkerFailed = { type: 'failed'; message: string };

/** Longest stretch of engine work between yields to the message loop (cancel messages arrive between slices). */
const SLICE_MS = 16;
let cancelled = false;
const post = (m: WorkerProgress | WorkerDone | WorkerFailed) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<WorkerStart | WorkerCancel>) => {
  if (e.data.type === 'cancel') {
    cancelled = true;
    return;
  }
  cancelled = false;
  const { project, spec, scenarioName, modelHash } = e.data;
  try {
    const run = createRun(project, spec, { scenarioName, modelHash });
    let last = 0;
    while (!run.done) {
      if (cancelled) {
        run.cancel();
        break;
      }
      // Work in slices of about one frame: some engines step one event at a time, and yielding
      // after each (timers are clamped to 4 ms) would make a run of a few thousand events take seconds.
      const sliceEnd = performance.now() + SLICE_MS;
      do run.step();
      while (!run.done && performance.now() < sliceEnd);
      const now = Date.now();
      if (now - last > 50 || run.done) {
        last = now;
        post({ type: 'progress', ...run.progress() });
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    post({ type: 'done', run: run.result() });
  } catch (err) {
    post({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
  }
};
