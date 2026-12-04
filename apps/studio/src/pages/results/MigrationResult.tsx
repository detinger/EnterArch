import { useMemo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import { replayOf, type MigrationRunRecord } from '@enterarch/simulation';
import { formatNumber, slug } from '../../lib/util.ts';
import { useRevealInModeler } from '../common.tsx';
import { DataTable } from '../../components/DataTable.tsx';
import { Gantt } from '../../components/charts.tsx';
import { ResultTabs, ViewReplay } from './parts.tsx';

type Row = MigrationRunRecord['schedule'][number];
type Plateau = MigrationRunRecord['timeline'][number];
type TraceRow = MigrationRunRecord['trace'][number];

const CONFLICT_LABELS: Record<MigrationRunRecord['conflicts'][number]['kind'], string> = {
  cycle: 'Dependency cycle',
  'fixed-start-before-prerequisite': 'Fixed start before prerequisite',
  'missing-work-package': 'Missing work package',
  'out-of-order': 'Plateaus out of order',
  'unreachable-plateau': 'Plateau not reachable',
  'no-requirements': 'No requirements',
};

export function MigrationResult({ project, run, compare }: { project: Project; run: MigrationRunRecord; compare: ReactNode }) {
  const unit = run.timeUnit;
  const reveal = useRevealInModeler();
  const names = useMemo(() => new Map([...run.schedule.map((s) => [s.workPackageId, s.name] as const), ...run.timeline.map((p) => [p.plateauId, p.name] as const)]), [run]);
  const nm = (id: string) => names.get(id) ?? project.elements[id]?.name ?? id;
  const markers = run.timeline.filter((p) => p.reachedAt !== null).map((p) => ({ x: p.reachedAt!, label: p.name || p.plateauId }));
  const replay = useMemo(() => replayOf(run)!, [run]);
  const conflictCount = run.conflicts.length;

  return (
    <ResultTabs
      tabs={[
        {
          id: 'schedule',
          label: 'Schedule',
          render: () => (
            <>
              <Gantt
                title={`Work package schedule (${unit}); vertical lines mark plateaus reached`}
                rows={run.schedule.map((s) => ({ id: s.workPackageId, label: s.name || s.workPackageId, start: s.start, end: s.finish, highlight: s.critical, detail: s.prerequisites.length ? `After: ${s.prerequisites.map(nm).join(', ')}` : 'No prerequisites' }))}
                xLabel={`Time (${unit})`}
                unit={unit}
                markers={markers}
                highlightLabel="Critical path"
              />
              <DataTable<Row>
                caption="Schedule"
                rows={run.schedule}
                rowKey={(s) => s.workPackageId}
                maxHeight={420}
                exportName={`${slug(run.scenarioName)}-schedule`}
                exportPreamble={[['run', run.id], ['model hash', run.modelHash], ['time unit', unit], []]}
                columns={[
                  { id: 'name', header: 'Work package', value: (s) => s.name || s.workPackageId },
                  { id: 'start', header: `Start (${unit})`, value: (s) => s.start ?? '', render: (s) => (s.start === null ? 'not scheduled' : formatNumber(s.start)), numeric: true },
                  { id: 'finish', header: `Finish (${unit})`, value: (s) => s.finish ?? '', render: (s) => (s.finish === null ? '—' : formatNumber(s.finish)), numeric: true },
                  { id: 'pre', header: 'Prerequisites', value: (s) => s.prerequisites.map(nm).join(', ') },
                  { id: 'crit', header: 'Critical', value: (s) => (s.critical ? 'yes' : ''), render: (s) => (s.critical ? <span className="badge badge--accent">critical</span> : '') },
                ]}
              />
            </>
          ),
        },
        {
          id: 'plateaus',
          label: 'Plateaus',
          render: () => (
            <DataTable<Plateau>
              caption="Plateau timeline"
              rows={run.timeline}
              rowKey={(p) => p.plateauId}
              exportName={`${slug(run.scenarioName)}-plateaus`}
              exportPreamble={[['run', run.id], ['model hash', run.modelHash], ['time unit', unit], []]}
              columns={[
                { id: 'name', header: 'Plateau', value: (p) => p.name || p.plateauId },
                { id: 'at', header: `Reached at (${unit})`, value: (p) => p.reachedAt ?? '', render: (p) => (p.reachedAt === null ? <span className="badge badge--warning">not reached</span> : formatNumber(p.reachedAt)), numeric: true },
                { id: 'req', header: 'Requires', value: (p) => p.requires.map(nm).join(', ') || '—' },
                { id: 'blocked', header: 'Blocked by', value: (p) => p.blockedBy.map(nm).join(', ') },
              ]}
            />
          ),
        },
        {
          id: 'conflicts',
          label: `Conflicts (${conflictCount})`,
          render: () =>
            conflictCount === 0 ? (
              <p>No conflicts: every scheduled prerequisite finishes before its dependent starts and each plateau's requirements are met.</p>
            ) : (
              <ul className="issue-list">
                {run.conflicts.map((c, i) => (
                  <li key={i} className="callout callout--warning">
                    <TriangleAlert aria-hidden="true" />
                    <div style={{ flex: 1 }}>
                      <strong>{CONFLICT_LABELS[c.kind] ?? c.kind}</strong>: {c.message}
                      {c.ids.some((id) => project.elements[id] || project.relationships[id]) && (
                        <div>
                          <button type="button" className="btn btn--sm btn--ghost" onClick={() => reveal(c.ids.filter((id) => project.elements[id] || project.relationships[id]))}>
                            Show in Modeler
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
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
            <DataTable<TraceRow>
              caption="Event trace"
              rows={run.trace}
              rowKey={(e) => String(e.seq)}
              maxHeight={520}
              limit={1000}
              exportName={`${slug(run.scenarioName)}-trace`}
              columns={[
                { id: 'seq', header: '#', value: (e) => e.seq, numeric: true },
                { id: 'time', header: `Time (${unit})`, value: (e) => e.time, render: (e) => formatNumber(e.time), numeric: true },
                { id: 'kind', header: 'Event', value: (e) => e.kind, render: (e) => <span className={`badge${e.kind === 'reach' ? ' badge--success' : e.kind === 'blocked' ? ' badge--warning' : ''}`}>{e.kind}</span> },
                { id: 'el', header: 'Element', value: (e) => nm(e.elementId) },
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
