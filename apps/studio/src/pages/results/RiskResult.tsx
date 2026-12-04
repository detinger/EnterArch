import type { ReactNode } from 'react';
import type { Project } from '@enterarch/archimate-core';
import type { RiskRunRecord } from '@enterarch/simulation';
import { formatNumber, slug } from '../../lib/util.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { Histogram, LineChart } from '../../components/charts.tsx';
import { ResultTabs } from './parts.tsx';

type Q = RiskRunRecord['quantiles'][number];
type E = RiskRunRecord['exceedance'][number];
type C = RiskRunRecord['convergence'][number];
type P = RiskRunRecord['perElement'][number];

const pLabel = (p: number) => `P${+(p * 100).toFixed(1)}`;
const pct = (v: number) => `${+(v * 100).toFixed(2)}%`;

export function RiskResult({ run, compare }: { project: Project; run: RiskRunRecord; compare: ReactNode }) {
  const unit = run.params.unit;
  const s = run.summary;
  const pre: [string, string | number][] = [['run', run.id], ['model hash', run.modelHash], ['seed', run.seed], ['samples', run.samples], ['loss unit', unit]];
  const markers = run.quantiles.filter((q) => [0.5, 0.95].some((p) => Math.abs(q.p - p) < 1e-9)).map((q) => ({ x: q.value, label: `${pLabel(q.p)} ${formatNumber(q.value)}` }));

  return (
    <ResultTabs
      tabs={[
        {
          id: 'distribution',
          label: 'Loss distribution',
          render: () => (
            <>
              <div className="kpi-grid" style={{ marginBottom: 12 }}>
                <div className="kpi">
                  <div className="kpi__label">Mean loss</div>
                  <div className="kpi__value">{formatNumber(s.mean)}</div>
                  <div className="kpi__detail">
                    {unit} · 95% CI {formatNumber(s.ci95[0])} – {formatNumber(s.ci95[1])}
                  </div>
                </div>
                <div className="kpi">
                  <div className="kpi__label">Standard deviation</div>
                  <div className="kpi__value">{formatNumber(s.sd)}</div>
                  <div className="kpi__detail">
                    {unit} · standard error {formatNumber(s.stdError)}
                  </div>
                </div>
                <div className="kpi">
                  <div className="kpi__label">Chance of any loss</div>
                  <div className="kpi__value">{pct(s.pAnyLoss)}</div>
                  <div className="kpi__detail">of {run.samples.toLocaleString()} samples</div>
                </div>
                <div className="kpi">
                  <div className="kpi__label">Range</div>
                  <div className="kpi__value">
                    {formatNumber(s.min)} – {formatNumber(s.max)}
                  </div>
                  <div className="kpi__detail">{unit}</div>
                </div>
              </div>
              <Histogram title={`Total loss per sample (${unit})`} bins={run.histogram} total={run.samples} xLabel={`Total loss (${unit})`} unit={unit} markers={markers} />
              <DataTable<Q>
                caption="Quantiles"
                rows={run.quantiles}
                rowKey={(q) => String(q.p)}
                exportName={`${slug(run.scenarioName)}-quantiles`}
                exportPreamble={[...pre, []]}
                columns={[
                  { id: 'p', header: 'Quantile', value: (q) => q.p, render: (q) => pLabel(q.p), numeric: true },
                  { id: 'v', header: `Loss (${unit})`, value: (q) => q.value, render: (q) => formatNumber(q.value), numeric: true },
                ]}
              />
              <p className="hint">Quantiles and the histogram are computed from the {run.samples.toLocaleString()} sampled totals. Sampling error shrinks with more samples; see Convergence.</p>
            </>
          ),
        },
        {
          id: 'exceedance',
          label: 'Exceedance',
          render: () => (
            <>
              <LineChart
                title={`Probability that total loss exceeds a threshold`}
                series={[{ id: 'exc', label: 'P(loss > x)', color: 'var(--chart-1)', points: run.exceedance.map((e) => ({ x: e.threshold, y: e.probability * 100 })) }]}
                xLabel={`Threshold (${unit})`}
                yLabel="Probability (%)"
                yDomain={[0, 100]}
                xUnit={unit}
                yUnit="%"
              />
              <DataTable<E>
                caption="Exceedance probabilities"
                rows={run.exceedance}
                rowKey={(e) => String(e.threshold)}
                exportName={`${slug(run.scenarioName)}-exceedance`}
                exportPreamble={[...pre, []]}
                columns={[
                  { id: 't', header: `Threshold (${unit})`, value: (e) => e.threshold, render: (e) => formatNumber(e.threshold), numeric: true },
                  { id: 'p', header: 'P(loss > threshold)', value: (e) => e.probability, render: (e) => pct(e.probability), numeric: true },
                ]}
              />
            </>
          ),
        },
        {
          id: 'convergence',
          label: 'Convergence',
          render: () => (
            <>
              <LineChart
                title="Running mean loss as samples accumulate, with its 95% interval"
                series={[{ id: 'mean', label: 'Running mean', color: 'var(--chart-1)', points: run.convergence.map((c) => ({ x: c.n, y: c.mean })) }]}
                band={{ label: '95% interval', color: 'var(--chart-1)', points: run.convergence.map((c) => ({ x: c.n, low: c.low, high: c.high })) }}
                xLabel="Samples"
                yLabel={`Mean loss (${unit})`}
                yUnit={unit}
              />
              <p className="hint">A narrowing, flattening band means more samples would change the mean little. A band still moving at the right edge means the estimate is not settled.</p>
              <DataTable<C>
                caption="Convergence"
                rows={run.convergence}
                rowKey={(c) => String(c.n)}
                exportName={`${slug(run.scenarioName)}-convergence`}
                exportPreamble={[...pre, []]}
                columns={[
                  { id: 'n', header: 'Samples', value: (c) => c.n, numeric: true },
                  { id: 'm', header: `Mean (${unit})`, value: (c) => c.mean, render: (c) => formatNumber(c.mean), numeric: true },
                  { id: 'lo', header: 'Low (95%)', value: (c) => c.low, render: (c) => formatNumber(c.low), numeric: true },
                  { id: 'hi', header: 'High (95%)', value: (c) => c.high, render: (c) => formatNumber(c.high), numeric: true },
                ]}
              />
            </>
          ),
        },
        {
          id: 'elements',
          label: 'Per element',
          render: () => (
            <DataTable<P>
              caption="Loss contribution per element"
              rows={run.perElement}
              rowKey={(p) => p.elementId}
              exportName={`${slug(run.scenarioName)}-per-element`}
              exportPreamble={[...pre, []]}
              columns={[
                { id: 'name', header: 'Element', value: (p) => p.elementName || p.elementId },
                { id: 'rate', header: 'Occurrence rate', value: (p) => p.occurrenceRate, render: (p) => pct(p.occurrenceRate), numeric: true },
                { id: 'mean', header: `Mean loss (${unit})`, value: (p) => p.meanLoss, render: (p) => formatNumber(p.meanLoss), numeric: true },
                { id: 'share', header: 'Share of total', value: (p) => p.share, render: (p) => pct(p.share), numeric: true },
              ]}
            />
          ),
        },
        { id: 'compare', label: 'Compare runs', render: () => compare },
      ]}
    />
  );
}
