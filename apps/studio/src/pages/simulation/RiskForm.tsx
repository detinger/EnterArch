import { X } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import { POLICIES } from '@enterarch/analysis';
import type { Distribution, RiskParams } from '@enterarch/simulation';
import { DistributionInput, ElementSelect, Num, NumberList, nameOf } from './fields.tsx';

const DEFAULT_IMPACT: Distribution = { kind: 'triangular', min: 1, mode: 2, max: 5 };

export function RiskForm({ project, params, onChange }: { project: Project; params: RiskParams; onChange: (p: RiskParams) => void }) {
  const dep = params.dependence;
  const setRisk = (i: number, patch: Partial<RiskParams['risks'][number]>) => onChange({ ...params, risks: params.risks.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  return (
    <>
      <section className="card">
        <h3>Risk events</h3>
        <p className="hint">Each sample draws whether each risk occurs (probability per sample) and, if it does, its loss in {params.unit || 'the loss unit'}.</p>
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th>Element</th>
                <th>Probability</th>
                <th>Loss when it occurs</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {params.risks.map((r, i) => (
                <tr key={r.elementId}>
                  <td>{nameOf(project, r.elementId)}</td>
                  <td>
                    <Num hideLabel label={`Probability for ${nameOf(project, r.elementId)}`} value={r.probability} min={0} max={1} step={0.01} width={72} onChange={(probability) => setRisk(i, { probability })} />
                  </td>
                  <td>
                    <DistributionInput label={`Loss for ${nameOf(project, r.elementId)}`} value={r.impact} onChange={(impact) => setRisk(i, { impact })} />
                  </td>
                  <td>
                    <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Remove risk ${nameOf(project, r.elementId)}`} onClick={() => onChange({ ...params, risks: params.risks.filter((_, j) => j !== i) })}>
                      <X size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ElementSelect project={project} label="Add risk event" value="" exclude={params.risks.map((r) => r.elementId)} placeholder="Add a risk event…" onChange={(id) => id && onChange({ ...params, risks: [...params.risks, { elementId: id, probability: 0.1, impact: DEFAULT_IMPACT }] })} />
      </section>

      <section className="card">
        <h3>Dependence</h3>
        <div className="field">
          <label htmlFor="risk-dep">How risks combine</label>
          <select
            id="risk-dep"
            className="select"
            value={dep.kind}
            onChange={(e) => onChange({ ...params, dependence: e.target.value === 'independent' ? { kind: 'independent' } : { kind: 'propagate', policyId: POLICIES[0].id, maxDepth: 3, affectedImpact: {} } })}
          >
            <option value="independent">Independent: each risk on its own draw</option>
            <option value="propagate">Propagate: an occurring risk also hits dependent elements</option>
          </select>
        </div>
        {dep.kind === 'propagate' && (
          <>
            <div className="field-row">
              <div className="field">
                <label htmlFor="risk-policy">Traversal policy</label>
                <select id="risk-policy" className="select" value={dep.policyId} onChange={(e) => onChange({ ...params, dependence: { ...dep, policyId: e.target.value } })}>
                  {POLICIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <Num label="Max depth" value={dep.maxDepth} min={1} onChange={(maxDepth) => onChange({ ...params, dependence: { ...dep, maxDepth } })} />
            </div>
            <span className="field__label">Loss added when an element is hit by propagation (once per sample)</span>
            <ul className="compact-list">
              {Object.entries(dep.affectedImpact).map(([id, d]) => (
                <li key={id} className="cluster" style={{ flexWrap: 'wrap' }}>
                  <span className="row__label">{nameOf(project, id)}</span>
                  <DistributionInput label={`Propagated loss at ${nameOf(project, id)}`} value={d} onChange={(x) => onChange({ ...params, dependence: { ...dep, affectedImpact: { ...dep.affectedImpact, [id]: x } } })} />
                  <button
                    type="button"
                    className="btn btn--icon btn--sm btn--ghost"
                    aria-label={`Remove propagated loss at ${nameOf(project, id)}`}
                    onClick={() => {
                      const next = { ...dep.affectedImpact };
                      delete next[id];
                      onChange({ ...params, dependence: { ...dep, affectedImpact: next } });
                    }}
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
            <ElementSelect project={project} label="Add affected element" value="" exclude={Object.keys(dep.affectedImpact)} placeholder="Add an affected element…" onChange={(id) => id && onChange({ ...params, dependence: { ...dep, affectedImpact: { ...dep.affectedImpact, [id]: DEFAULT_IMPACT } } })} />
          </>
        )}
      </section>

      <section className="card">
        <h3>Sampling</h3>
        <div className="field-row">
          <Num label="Samples" value={params.samples} min={1} step={1000} onChange={(samples) => onChange({ ...params, samples })} />
          <Num label="Random seed" value={params.seed} onChange={(seed) => onChange({ ...params, seed })} />
          <div className="field">
            <label htmlFor="risk-unit">Loss unit</label>
            <input id="risk-unit" className="input" style={{ width: 90 }} value={params.unit} onChange={(e) => onChange({ ...params, unit: e.target.value })} />
          </div>
        </div>
        <NumberList label="Quantiles" value={params.quantiles} onChange={(quantiles) => onChange({ ...params, quantiles })} hint="Probabilities between 0 and 1, e.g. 0.5, 0.9, 0.95, 0.99." />
        <NumberList label="Exceedance thresholds" value={params.thresholds} onChange={(thresholds) => onChange({ ...params, thresholds })} hint="Losses for P(total loss > threshold). Leave empty to let the engine pick points." />
      </section>
    </>
  );
}
