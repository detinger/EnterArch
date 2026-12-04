import type { RunRecord } from '@enterarch/simulation';
import { formatNumber } from '../../lib/util.ts';

/** One-line key figure for run lists and status lines. */
export function runHeadline(run: RunRecord): string {
  switch (run.mode) {
    case 'impact-propagation':
      return `${run.affected.length} affected`;
    case 'behaviour':
      return `${run.activations.reduce((n, a) => n + a.count, 0)} activations`;
    case 'migration': {
      const reached = run.timeline.filter((t) => t.reachedAt !== null).length;
      return `${reached}/${run.timeline.length} plateaus reached${run.conflicts.length ? ` · ${run.conflicts.length} conflicts` : ''}`;
    }
    case 'monte-carlo-risk':
      return `mean loss ${formatNumber(run.summary.mean)} ${run.params.unit}`;
    case 'capacity':
      return `${run.endToEnd.completed} completed`;
  }
}
