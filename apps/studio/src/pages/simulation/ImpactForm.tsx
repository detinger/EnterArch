import { typeLabel, type Project, type RelationshipType } from '@enterarch/archimate-core';
import { POLICIES, getPolicy } from '@enterarch/analysis';
import type { ImpactScenarioParams } from '@enterarch/simulation';
import { ElementPicker } from '../Analysis.tsx';
import { BoundsFields, DelayInput, Num, nameOf } from './fields.tsx';

export const IMPACT_REL_TYPES: RelationshipType[] = ['serving', 'realization', 'assignment', 'access', 'composition', 'aggregation', 'triggering', 'flow'];

export function ImpactForm({ project, params, onChange }: { project: Project; params: ImpactScenarioParams; onChange: (p: ImpactScenarioParams) => void }) {
  const policy = getPolicy(params.policyId);
  return (
    <>
      <section className="card">
        <ElementPicker
          project={project}
          id="sim-seeds"
          label="Disruption seeds"
          value={params.seeds.map((s) => s.elementId)}
          onChange={(ids) => onChange({ ...params, seeds: ids.map((elementId) => params.seeds.find((s) => s.elementId === elementId) ?? { elementId, time: 0 }) })}
        />
        {params.seeds.length > 0 && (
          <div className="field">
            <span className="field__label">Seed start times ({params.timeUnit})</span>
            {params.seeds.map((s) => (
              <div key={s.elementId} className="cluster" style={{ flexWrap: 'nowrap' }}>
                <span className="row__label">{nameOf(project, s.elementId)}</span>
                <Num hideLabel label={`Start time for ${nameOf(project, s.elementId)}`} value={s.time} onChange={(time) => onChange({ ...params, seeds: params.seeds.map((x) => (x.elementId === s.elementId ? { ...x, time } : x)) })} />
              </div>
            ))}
          </div>
        )}
        <ElementPicker project={project} id="sim-res" label="Resilient elements (stop propagation)" value={params.resilient} onChange={(resilient) => onChange({ ...params, resilient })} />
        <BoundsFields value={params} onChange={onChange} />
      </section>
      <section className="card">
        <h3>Propagation convention</h3>
        <div className="field">
          <label htmlFor="sim-policy">Traversal policy</label>
          <select id="sim-policy" className="select" value={params.policyId} onChange={(e) => onChange({ ...params, policyId: e.target.value })}>
            {POLICIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <span className="hint">{policy?.description}</span>
        </div>
        <h4>Delay per relationship type ({params.timeUnit})</h4>
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th>Relationship</th>
                <th>Direction</th>
                <th>Delay</th>
              </tr>
            </thead>
            <tbody>
              {IMPACT_REL_TYPES.map((t) => (
                <tr key={t}>
                  <td>{typeLabel(project.edition, t)}</td>
                  <td className="hint">{t === 'access' ? 'by mode' : policy?.byType[t]}</td>
                  <td>
                    <DelayInput label={`${t} delay`} value={params.delays[t] ?? { kind: 'fixed', value: 1 }} onChange={(d) => onChange({ ...params, delays: { ...params.delays, [t]: d } })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">Relationship types not listed do not propagate under the chosen policy. Each element is disrupted at most once (first arrival wins); ties are broken by element id.</p>
      </section>
    </>
  );
}
