import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import type { CapacityRunRecord } from '@enterarch/simulation';
import { formatNumber, slug } from '../../lib/util.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { Legend, LineChart } from '../../components/charts.tsx';
import { ResultTabs } from './parts.tsx';

type Station = CapacityRunRecord['stations'][number];
type Point = CapacityRunRecord['series'][number];

export function CapacityResult({ run, compare }: { project: Project; run: CapacityRunRecord; compare: ReactNode }) {
  const unit = run.timeUnit;
  const c = run.conservation;
  const e = run.endToEnd;
  const yMax = Math.max(1, ...run.series.flatMap((p) => [...p.queues, ...p.busy]));
  const pre: [string, string | number][] = [['run', run.id], ['model hash', run.modelHash], ['seed', run.seed], ['time unit', unit]];

  return (
    <ResultTabs
      tabs={[
        {
          id: 'stations',
          label: 'Stations',
          render: () => (
            <>
              <div className={`callout ${c.holds ? 'callout--success' : 'callout--error'}`} style={{ marginBottom: 12 }}>
                {c.holds ? <CircleCheck aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
                <div>
                  <strong>{c.holds ? 'Request count balances' : 'Request count does not balance'}</strong>: {c.arrived} arrived = {c.completed} completed + {c.inSystem} still in the system + {c.dropped} dropped
                  {run.params.warmup > 0 ? ` (requests arriving at or after the warm-up, ${formatNumber(run.params.warmup)} ${unit})` : ''}.
                </div>
              </div>
              <DataTable<Station>
                caption="Stations"
                rows={run.stations}
                rowKey={(s) => s.elementId}
                exportName={`${slug(run.scenarioName)}-stations`}
                exportPreamble={[...pre, ['warm-up', run.params.warmup], []]}
                columns={[
                  { id: 'name', header: 'Station', value: (s) => s.elementName || s.elementId },
                  { id: 'servers', header: 'Servers', value: (s) => s.servers, numeric: true },
                  { id: 'disc', header: 'Order', value: (s) => run.params.stations.find((p) => p.elementId === s.elementId)?.discipline ?? '' },
                  { id: 'util', header: 'Utilisation', value: (s) => s.utilization, render: (s) => `${(s.utilization * 100).toFixed(1)}%`, numeric: true },
                  { id: 'arr', header: 'Arrived', value: (s) => s.arrived, numeric: true },
                  { id: 'done', header: 'Completed', value: (s) => s.completed, numeric: true },
                  { id: 'drop', header: 'Dropped', value: (s) => s.dropped, numeric: true },
                  { id: 'mq', header: 'Mean queue', value: (s) => s.meanQueue, render: (s) => formatNumber(s.meanQueue), numeric: true },
                  { id: 'xq', header: 'Max queue', value: (s) => s.maxQueue, numeric: true },
                  { id: 'mw', header: `Mean wait (${unit})`, value: (s) => s.meanWait, render: (s) => formatNumber(s.meanWait), numeric: true },
                  { id: 'pw', header: `P95 wait (${unit})`, value: (s) => s.p95Wait, render: (s) => formatNumber(s.p95Wait), numeric: true },
                  { id: 'tp', header: `Throughput (per ${unit})`, value: (s) => s.throughput, render: (s) => formatNumber(s.throughput, 3), numeric: true },
                ]}
              />
            </>
          ),
        },
        {
          id: 'backlog',
          label: 'Backlog over time',
          render: () => (
            <>
              <Legend
                items={[
                  { label: 'Waiting requests', color: 'var(--chart-1)' },
                  { label: 'Busy servers', color: 'var(--chart-2)' },
                ]}
              />
              <p className="hint">One panel per station, all on the same scale, so heights compare directly.</p>
              <div className="small-multiples">
                {run.stations.map((s, i) => (
                  <LineChart
                    key={s.elementId}
                    title={`${i + 1}. ${s.elementName || s.elementId}`}
                    step
                    hideLegend
                    height={200}
                    yDomain={[0, yMax]}
                    xLabel={`Time (${unit})`}
                    yLabel="Requests"
                    xUnit={unit}
                    series={[
                      { id: 'q', label: 'Waiting requests', color: 'var(--chart-1)', points: run.series.map((p) => ({ x: p.time, y: p.queues[i] ?? 0 })) },
                      { id: 'b', label: 'Busy servers', color: 'var(--chart-2)', points: run.series.map((p) => ({ x: p.time, y: p.busy[i] ?? 0 })) },
                    ]}
                  />
                ))}
              </div>
              <DataTable<Point>
                caption="Backlog series"
                rows={run.series}
                rowKey={(p) => String(p.time)}
                maxHeight={300}
                exportName={`${slug(run.scenarioName)}-backlog`}
                exportPreamble={[...pre, []]}
                columns={[
                  { id: 't', header: `Time (${unit})`, value: (p) => p.time, render: (p) => formatNumber(p.time), numeric: true },
                  ...run.stations.flatMap((s, i) => [
                    { id: `q${i}`, header: `${s.elementName || s.elementId}: waiting`, value: (p: Point) => p.queues[i] ?? 0, numeric: true },
                    { id: `b${i}`, header: `${s.elementName || s.elementId}: busy`, value: (p: Point) => p.busy[i] ?? 0, numeric: true },
                  ]),
                ]}
              />
            </>
          ),
        },
        {
          id: 'latency',
          label: 'End-to-end latency',
          render: () => (
            <>
              <div className="kpi-grid">
                {(
                  [
                    ['Completed requests', e.completed, ''],
                    ['Mean latency', e.meanLatency, unit],
                    ['Median latency', e.p50, unit],
                    ['P95 latency', e.p95, unit],
                    ['Longest', e.max, unit],
                  ] as const
                ).map(([label, v, u]) => (
                  <div className="kpi" key={label}>
                    <div className="kpi__label">{label}</div>
                    <div className="kpi__value">{formatNumber(v)}</div>
                    <div className="kpi__detail">{u}</div>
                  </div>
                ))}
              </div>
              <p className="hint">Latency is measured from arrival at the first station to completion at the last, for requests arriving after the warm-up ({formatNumber(run.params.warmup)} {unit}).</p>
            </>
          ),
        },
        { id: 'compare', label: 'Compare runs', render: () => compare },
      ]}
    />
  );
}
