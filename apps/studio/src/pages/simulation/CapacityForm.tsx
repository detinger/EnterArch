import { useState } from 'react';
import { ArrowDown, ArrowUp, Wand2, X } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import { mean, suggestStations, type CapacityParams } from '@enterarch/simulation';
import { BoundsFields, DistributionInput, ElementSelect, Num, OptNum, nameOf } from './fields.tsx';

type Station = CapacityParams['stations'][number];
const newStation = (elementId: string): Station => ({ elementId, servers: 1, service: { kind: 'exponential', mean: 1 }, discipline: 'fifo' });

/** Offered load per server, λ·E[S]/c: at or above 1 the queue grows without bound. */
function offeredLoad(params: CapacityParams, s: Station): number | null {
  const lambda = params.arrivals.kind === 'poisson' ? params.arrivals.rate : params.arrivals.interval > 0 ? 1 / params.arrivals.interval : Number.NaN;
  try {
    const rho = (lambda * mean(s.service)) / s.servers;
    return Number.isFinite(rho) ? rho : null;
  } catch {
    return null;
  }
}

export function CapacityForm({ project, params, onChange }: { project: Project; params: CapacityParams; onChange: (p: CapacityParams) => void }) {
  const [entry, setEntry] = useState(params.stations[0]?.elementId ?? '');
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const setStation = (i: number, patch: Partial<Station>) => onChange({ ...params, stations: params.stations.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: number) => {
    const next = [...params.stations];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange({ ...params, stations: next });
  };
  const suggest = () => {
    try {
      const ids = suggestStations(project, entry);
      onChange({ ...params, stations: ids.map((id) => params.stations.find((s) => s.elementId === id) ?? newStation(id)) });
      setSuggestError(null);
    } catch (e) {
      setSuggestError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <section className="card">
        <h3>Stations</h3>
        <p className="hint">A request visits the stations in order (for example process → application service → component → node). Each station has servers and a service-time distribution in {params.timeUnit}.</p>
        <div className="cluster" style={{ gap: 4, marginBottom: 8 }}>
          <ElementSelect project={project} label="Entry element" value={entry} onChange={setEntry} placeholder="Entry element…" />
          <button type="button" className="btn btn--sm" disabled={!entry} onClick={suggest} title="Follow providers (serving, realization, assignment) from the entry element">
            <Wand2 size={14} /> Suggest chain
          </button>
        </div>
        {suggestError && <p className="hint">{suggestError}</p>}
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th>#</th>
                <th>Station</th>
                <th>Servers</th>
                <th>Service time</th>
                <th>Order</th>
                <th>Queue limit</th>
                <th className="num" title="Offered load per server (λ·E[S]/c)">Load</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {params.stations.map((s, i) => {
                const rho = offeredLoad(params, s);
                const name = nameOf(project, s.elementId);
                return (
                  <tr key={s.elementId}>
                    <td className="num">{i + 1}</td>
                    <td>{name}</td>
                    <td>
                      <Num hideLabel label={`Servers at ${name}`} value={s.servers} min={1} step={1} width={60} onChange={(servers) => setStation(i, { servers })} />
                    </td>
                    <td>
                      <DistributionInput label={`Service time at ${name}`} value={s.service} onChange={(service) => setStation(i, { service })} />
                    </td>
                    <td>
                      <select className="select select--sm" aria-label={`Queue order at ${name}`} value={s.discipline} onChange={(e) => setStation(i, { discipline: e.target.value as Station['discipline'] })}>
                        <option value="fifo">First in, first out</option>
                        <option value="lifo">Last in, first out</option>
                        <option value="shortest-first">Shortest job first</option>
                      </select>
                    </td>
                    <td>
                      <OptNum label={`Queue limit at ${name}`} value={s.queueLimit} onChange={(queueLimit) => setStation(i, { queueLimit })} />
                    </td>
                    <td className="num">
                      {rho === null ? '—' : rho.toFixed(2)}
                      {rho !== null && rho >= 1 && (
                        <span className="badge badge--warning" style={{ marginLeft: 4 }}>
                          overloaded
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="cluster" style={{ flexWrap: 'nowrap', gap: 0 }}>
                        <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Move ${name} down`} disabled={i === params.stations.length - 1} onClick={() => move(i, 1)}>
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Remove ${name}`} onClick={() => onChange({ ...params, stations: params.stations.filter((_, j) => j !== i) })}>
                          <X size={14} />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ElementSelect project={project} label="Add station" value="" exclude={params.stations.map((s) => s.elementId)} placeholder="Add a station…" onChange={(id) => id && onChange({ ...params, stations: [...params.stations, newStation(id)] })} />
        <p className="hint">Load is the offered work per server from the means alone. At 1 or above the backlog grows for as long as the run lasts.</p>
      </section>

      <section className="card">
        <h3>Arrivals and measurement</h3>
        <div className="field-row">
          <div className="field">
            <label htmlFor="cap-arr">Arrivals</label>
            <select id="cap-arr" className="select" value={params.arrivals.kind} onChange={(e) => onChange({ ...params, arrivals: e.target.value === 'poisson' ? { kind: 'poisson', rate: 1 } : { kind: 'fixed-interval', interval: 1 } })}>
              <option value="poisson">Poisson (random, given rate)</option>
              <option value="fixed-interval">Fixed interval</option>
            </select>
          </div>
          {params.arrivals.kind === 'poisson' ? (
            <Num label={`Rate (per ${params.timeUnit})`} value={params.arrivals.rate} min={0} step={0.1} onChange={(rate) => onChange({ ...params, arrivals: { kind: 'poisson', rate } })} />
          ) : (
            <Num label={`Interval (${params.timeUnit})`} value={params.arrivals.interval} min={0} step={0.1} onChange={(interval) => onChange({ ...params, arrivals: { kind: 'fixed-interval', interval } })} />
          )}
          <Num label={`Warm-up (${params.timeUnit})`} value={params.warmup} min={0} onChange={(warmup) => onChange({ ...params, warmup })} />
          <Num label="Series points" value={params.seriesPoints} min={2} onChange={(seriesPoints) => onChange({ ...params, seriesPoints })} />
        </div>
        <BoundsFields value={params} onChange={onChange} />
      </section>
    </>
  );
}
