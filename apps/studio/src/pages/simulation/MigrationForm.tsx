import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import type { MigrationParams } from '@enterarch/simulation';
import { ElementPicker } from '../Analysis.tsx';
import { BoundsFields, ElementSelect, Num, OptNum, OrderedIds, nameOf } from './fields.tsx';

const WP = ['work-package'] as const;

export function MigrationForm({ project, params, onChange }: { project: Project; params: MigrationParams; onChange: (p: MigrationParams) => void }) {
  const workPackages = Object.values(project.elements)
    .filter((e) => e.type === 'work-package')
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
  const [dep, setDep] = useState({ from: '', to: '' });
  const setWork = (id: string, patch: Partial<MigrationParams['work'][string]>) => {
    const cur = params.work[id] ?? { duration: 1 };
    const next = { ...cur, ...patch };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k];
    onChange({ ...params, work: { ...params.work, [id]: next } });
  };
  const setTransition = (plateauId: string, requires: string[] | null) => {
    const next = { ...params.transitions };
    if (requires) next[plateauId] = { requires };
    else delete next[plateauId];
    onChange({ ...params, transitions: next });
  };

  return (
    <>
      <section className="card">
        <OrderedIds project={project} label="Plateaus, baseline first" ids={params.plateaus} types={['plateau']} describe={(_, i) => (i === 0 ? 'baseline' : `transition ${i}`)} onChange={(plateaus) => onChange({ ...params, plateaus })} />
        <BoundsFields value={params} onChange={onChange} />
        <p className="hint">Times are numbers in the time unit (for example weeks from now). Dates are not interpreted.</p>
      </section>

      <section className="card">
        <h3>Work packages ({params.timeUnit})</h3>
        {workPackages.length === 0 ? (
          <p className="hint">This model has no work packages.</p>
        ) : (
          <div className="table-wrap" style={{ maxHeight: 300 }}>
            <table className="table table--compact">
              <thead>
                <tr>
                  <th>Work package</th>
                  <th>Duration</th>
                  <th>Not before</th>
                  <th>Fixed start</th>
                </tr>
              </thead>
              <tbody>
                {workPackages.map((w) => {
                  const cur = params.work[w.id] ?? { duration: 1 };
                  return (
                    <tr key={w.id}>
                      <td>{w.name || w.id}</td>
                      <td>
                        <Num hideLabel label={`Duration of ${w.name}`} value={cur.duration} min={0} width={72} onChange={(duration) => setWork(w.id, { duration })} />
                      </td>
                      <td>
                        <OptNum label={`Earliest start of ${w.name}`} value={cur.notBefore} onChange={(notBefore) => setWork(w.id, { notBefore })} />
                      </td>
                      <td>
                        <OptNum label={`Fixed start of ${w.name}`} value={cur.fixedStart} onChange={(fixedStart) => setWork(w.id, { fixedStart })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <h4>Extra prerequisites</h4>
        <p className="hint">Triggering relationships between work packages already count as finish-to-start prerequisites.</p>
        <ul className="compact-list">
          {params.dependencies.map((d, i) => (
            <li key={`${d.from}-${d.to}-${i}`} className="cluster" style={{ flexWrap: 'nowrap' }}>
              <span className="row__label">
                {nameOf(project, d.from)} → {nameOf(project, d.to)}
              </span>
              <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Remove prerequisite ${nameOf(project, d.from)} before ${nameOf(project, d.to)}`} onClick={() => onChange({ ...params, dependencies: params.dependencies.filter((_, j) => j !== i) })}>
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
        <div className="cluster" style={{ gap: 4 }}>
          <ElementSelect project={project} label="Prerequisite work package" types={WP} value={dep.from} onChange={(from) => setDep({ ...dep, from })} placeholder="Finishes first…" />
          <ElementSelect project={project} label="Dependent work package" types={WP} value={dep.to} exclude={[dep.from]} onChange={(to) => setDep({ ...dep, to })} placeholder="…then starts" />
          <button
            type="button"
            className="btn btn--sm"
            disabled={!dep.from || !dep.to || dep.from === dep.to}
            onClick={() => {
              onChange({ ...params, dependencies: [...params.dependencies, dep] });
              setDep({ from: '', to: '' });
            }}
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </section>

      {params.plateaus.length > 1 && (
        <section className="card">
          <h3>Transition conditions</h3>
          <p className="hint">By default each plateau requires the work packages the model links to it; the rule used is stated with the run. Override it here with an explicit list.</p>
          {params.plateaus.slice(1).map((pid) => {
            const t = params.transitions[pid];
            return (
              <div key={pid} className="field">
                <label className="check">
                  <input type="checkbox" checked={!!t} onChange={(e) => setTransition(pid, e.target.checked ? [] : null)} /> Explicit requirements for {nameOf(project, pid)}
                </label>
                {t && <ElementPicker project={project} id={`mig-req-${pid}`} label={`Work packages required to reach ${nameOf(project, pid)}`} types={WP} value={t.requires} onChange={(requires) => setTransition(pid, requires)} />}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
