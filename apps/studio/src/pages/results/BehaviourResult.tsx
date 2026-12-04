import { useMemo, type ReactNode } from 'react';
import { typeLabel, type EditionId, type Project } from '@enterarch/archimate-core';
import { activationIntervals, replayOf, type BehaviourEvent, type BehaviourRunRecord } from '@enterarch/simulation';
import { formatNumber, slug } from '../../lib/util.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { Gantt, type GanttRow } from '../../components/charts.tsx';
import { ResultTabs, ViewReplay } from './parts.tsx';

type Activation = BehaviourRunRecord['activations'][number];
const GANTT_LIMIT = 80;

const KIND_BADGE: Partial<Record<BehaviourEvent['kind'], string>> = { start: 'badge--accent', complete: 'badge--success', choose: 'badge--primary', wait: 'badge--warning', drop: 'badge--warning', limit: 'badge--error' };

export function BehaviourResult({ project, run, compare }: { project: Project; run: BehaviourRunRecord; compare: ReactNode }) {
  const unit = run.timeUnit;
  const names = useMemo(() => new Map(run.activations.map((a) => [a.elementId, a.elementName])), [run]);
  const nm = (id?: string) => (id ? (names.get(id) ?? project.elements[id]?.name ?? id) : '');
  const relLabel = (id?: string) => (id && project.relationships[id] ? typeLabel(project.edition, project.relationships[id].type) : (id ?? ''));
  const intervals = useMemo(() => activationIntervals(run), [run]);
  const rows: GanttRow[] = intervals.slice(0, GANTT_LIMIT).map((iv) => ({
    id: `${iv.elementId}#${iv.instance}`,
    label: `${nm(iv.elementId)}${iv.instance > 1 ? ` (${iv.instance})` : ''}`,
    start: iv.start,
    end: iv.end ?? iv.start,
    detail: iv.end === null ? 'Did not complete before the run stopped.' : undefined,
  }));
  const replay = useMemo(() => replayOf(run)!, [run]);

  return (
    <ResultTabs
      tabs={[
        {
          id: 'activations',
          label: 'Activations',
          render: () => (
            <>
              <Gantt title={`Activation intervals (${unit})`} rows={rows} xLabel={`Time (${unit})`} unit={unit} />
              {intervals.length > GANTT_LIMIT && <p className="hint">The chart shows the first {GANTT_LIMIT} of {intervals.length} activations; the trace lists all of them.</p>}
              <DataTable<Activation>
                caption="Activations per element"
                rows={run.activations}
                rowKey={(a) => a.elementId}
                maxHeight={420}
                exportName={`${slug(run.scenarioName)}-activations`}
                exportPreamble={[['run', run.id], ['model hash', run.modelHash], ['seed', run.seed], ['time unit', unit], []]}
                columns={[
                  { id: 'name', header: 'Element', value: (a) => a.elementName || a.elementId },
                  { id: 'type', header: 'Type', value: (a) => typeLabel(run.edition as EditionId, a.elementType) },
                  { id: 'count', header: 'Activations', value: (a) => a.count, numeric: true },
                  { id: 'first', header: `First start (${unit})`, value: (a) => a.firstStart, render: (a) => formatNumber(a.firstStart), numeric: true },
                  { id: 'last', header: `Last completion (${unit})`, value: (a) => a.lastComplete ?? '', render: (a) => (a.lastComplete === null ? 'not completed' : formatNumber(a.lastComplete)), numeric: true },
                ]}
              />
            </>
          ),
        },
        {
          id: 'replay',
          label: 'Replay on view',
          render: () => (
            <ViewReplay project={project} replay={replay} />
          ),
        },
        {
          id: 'trace',
          label: 'Event trace',
          render: () => (
            <DataTable<BehaviourEvent>
              caption="Event trace"
              rows={run.trace}
              rowKey={(e) => String(e.seq)}
              maxHeight={520}
              limit={1000}
              exportName={`${slug(run.scenarioName)}-trace`}
              exportPreamble={[['run', run.id], ['model hash', run.modelHash], ['seed', run.seed], ['time unit', unit], []]}
              columns={[
                { id: 'seq', header: '#', value: (e) => e.seq, numeric: true },
                { id: 'time', header: `Time (${unit})`, value: (e) => e.time, render: (e) => formatNumber(e.time), numeric: true },
                { id: 'kind', header: 'Event', value: (e) => e.kind, render: (e) => <span className={`badge ${KIND_BADGE[e.kind] ?? ''}`}>{e.kind}</span> },
                { id: 'el', header: 'Element', value: (e) => nm(e.elementId) },
                { id: 'inst', header: 'Instance', value: (e) => e.instance, numeric: true },
                { id: 'from', header: 'From', value: (e) => nm(e.fromElementId) },
                { id: 'rel', header: 'Relationship', value: (e) => relLabel(e.relationshipId) },
                { id: 'note', header: 'Note', value: (e) => e.note ?? '' },
              ]}
            />
          ),
        },
        { id: 'compare', label: 'Compare runs', render: () => compare },
      ]}
    />
  );
}
