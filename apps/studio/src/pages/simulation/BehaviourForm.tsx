import { useMemo } from 'react';
import { JUNCTION_TYPE, typeLabel, type Project, type Relationship } from '@enterarch/archimate-core';
import type { BehaviourParams, BranchRule } from '@enterarch/simulation';
import { ElementPicker } from '../Analysis.tsx';
import { BoundsFields, DelayInput, Num, NumberList, nameOf } from './fields.tsx';

type Flow = 'triggering' | 'flow';

/** Elements reachable from the starts along the chosen relationship types (source → target), with their eligible in/out relationships. */
function reachable(project: Project, starts: string[], types: Flow[]) {
  const out = new Map<string, Relationship[]>();
  const inc = new Map<string, Relationship[]>();
  for (const r of Object.values(project.relationships)) {
    if (!types.includes(r.type as Flow)) continue;
    out.set(r.source, [...(out.get(r.source) ?? []), r]);
    inc.set(r.target, [...(inc.get(r.target) ?? []), r]);
  }
  const seen = new Set<string>();
  const queue = [...starts];
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id) || !project.elements[id]) continue;
    seen.add(id);
    for (const r of out.get(id) ?? []) queue.push(r.target);
  }
  const ids = [...seen].sort((a, b) => nameOf(project, a).localeCompare(nameOf(project, b)));
  const byId = (a: Relationship, b: Relationship) => (a.id < b.id ? -1 : 1);
  return ids.map((id) => ({ id, out: (out.get(id) ?? []).filter((r) => seen.has(r.target)).sort(byId), inc: (inc.get(id) ?? []).filter((r) => seen.has(r.source)).sort(byId) }));
}

export function BehaviourForm({ project, params, onChange }: { project: Project; params: BehaviourParams; onChange: (p: BehaviourParams) => void }) {
  const graph = useMemo(() => reachable(project, params.starts.map((s) => s.elementId), params.relationshipTypes), [project, params.starts, params.relationshipTypes]);
  const isJunction = (id: string) => project.elements[id]?.type === JUNCTION_TYPE;
  const junctionKind = (id: string) => project.elements[id]?.junctionType ?? 'and';
  const splits = graph.filter((n) => n.out.length > 1);
  const joins = graph.filter((n) => n.inc.length > 1);
  const activities = graph.filter((n) => !isJunction(n.id));
  const toggleType = (t: Flow, on: boolean) => onChange({ ...params, relationshipTypes: on ? [...new Set([...params.relationshipTypes, t])] : params.relationshipTypes.filter((x) => x !== t) });
  const setBranch = (id: string, rule: BranchRule | null) => {
    const next = { ...params.branchRules };
    if (rule) next[id] = rule;
    else delete next[id];
    onChange({ ...params, branchRules: next });
  };
  const setJoin = (id: string, rule: 'all' | 'any' | '') => {
    const next = { ...params.joinRules };
    if (rule) next[id] = rule;
    else delete next[id];
    onChange({ ...params, joinRules: next });
  };
  const relLabel = (r: Relationship) => `${typeLabel(project.edition, r.type)} → ${nameOf(project, r.target)}`;
  // An element can start several times (e.g. one activation per arriving order), so starts are edited per element as a list of times.
  const startGroups = useMemo(() => {
    const byElement = new Map<string, number[]>();
    for (const s of params.starts) byElement.set(s.elementId, [...(byElement.get(s.elementId) ?? []), s.time]);
    return byElement;
  }, [params.starts]);
  const setStarts = (groups: [string, number[]][]) => onChange({ ...params, starts: groups.flatMap(([elementId, times]) => times.map((time) => ({ elementId, time }))) });

  return (
    <>
      <section className="card">
        <ElementPicker
          project={project}
          id="beh-starts"
          label="Start elements"
          hint="Typically events or the first process. Each start creates one activation at its start time."
          value={[...startGroups.keys()]}
          onChange={(ids) => setStarts(ids.map((id) => [id, startGroups.get(id) ?? [0]]))}
        />
        {startGroups.size > 0 && (
          <div className="field">
            <span className="field__label">Start times ({params.timeUnit})</span>
            <span className="hint">Separate several times with commas: each one starts the element once.</span>
            {[...startGroups].map(([id, times]) => (
              <NumberList
                // Remount when the times change from outside (another scenario), since the list is edited as text.
                key={`${id}:${times.join(',')}`}
                label={`${nameOf(project, id)}${times.length > 1 ? ` (${times.length} starts)` : ''}`}
                value={times}
                onChange={(next) => setStarts([...startGroups].map(([x, t]) => [x, x === id ? next : t] as [string, number[]]).filter(([, t]) => t.length > 0))}
              />
            ))}
          </div>
        )}
        <div className="field">
          <span className="field__label">Tokens travel along</span>
          <div className="cluster">
            {(['triggering', 'flow'] as Flow[]).map((t) => (
              <label key={t} className="check">
                <input type="checkbox" checked={params.relationshipTypes.includes(t)} onChange={(e) => toggleType(t, e.target.checked)} /> {typeLabel(project.edition, t)}
              </label>
            ))}
          </div>
        </div>
        <BoundsFields value={params} onChange={onChange} />
      </section>

      <section className="card">
        <h3>Timing ({params.timeUnit})</h3>
        <div className="field">
          <span className="field__label">Default activity duration</span>
          <DelayInput label="Default activity duration" value={params.defaultDuration} onChange={(defaultDuration) => onChange({ ...params, defaultDuration })} />
        </div>
        <div className="field-row">
          {(['triggering', 'flow'] as Flow[]).map((t) => (
            <div className="field" key={t}>
              <span className="field__label">{typeLabel(project.edition, t)} delay</span>
              <DelayInput label={`${t} link delay`} value={params.linkDelays[t] ?? { kind: 'fixed', value: 0 }} onChange={(d) => onChange({ ...params, linkDelays: { ...params.linkDelays, [t]: d } })} />
            </div>
          ))}
        </div>
        {activities.length > 0 && (
          <details>
            <summary>Per-element durations ({activities.length} reachable elements)</summary>
            <div className="table-wrap" style={{ maxHeight: 260 }}>
              <table className="table table--compact">
                <tbody>
                  {activities.map((n) => {
                    const d = params.durations[n.id];
                    return (
                      <tr key={n.id}>
                        <td>{nameOf(project, n.id)}</td>
                        <td>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={!!d}
                              onChange={(e) => {
                                const next = { ...params.durations };
                                if (e.target.checked) next[n.id] = params.defaultDuration;
                                else delete next[n.id];
                                onChange({ ...params, durations: next });
                              }}
                            />{' '}
                            own
                          </label>
                        </td>
                        <td>{d ? <DelayInput label={`Duration of ${nameOf(project, n.id)}`} value={d} onChange={(x) => onChange({ ...params, durations: { ...params.durations, [n.id]: x } })} /> : <span className="hint">default</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      <section className="card">
        <h3>Splits and joins</h3>
        <div className="field-row">
          <div className="field">
            <label htmlFor="beh-split">Default split</label>
            <select id="beh-split" className="select" value={params.defaultSplit} onChange={(e) => onChange({ ...params, defaultSplit: e.target.value as BehaviourParams['defaultSplit'] })}>
              <option value="all">All outgoing (parallel)</option>
              <option value="first">First by relationship id</option>
              <option value="exclusive-uniform">One, chosen at random (equal weights)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="beh-join">Default join</label>
            <select id="beh-join" className="select" value={params.defaultJoin} onChange={(e) => onChange({ ...params, defaultJoin: e.target.value as 'any' | 'all' })}>
              <option value="any">Any arrival starts it</option>
              <option value="all">Wait for all incoming</option>
            </select>
          </div>
        </div>
        <p className="hint">AND junctions always split to all and join on all; OR junctions join on any. The rules applied are listed with each run.</p>
        {splits.length === 0 && joins.length === 0 && <p className="hint">No reachable element has more than one eligible outgoing or incoming relationship.</p>}
        {splits.length > 0 && (
          <div className="table-wrap" style={{ maxHeight: 280 }}>
            <table className="table table--compact">
              <caption className="visually-hidden">Split rules</caption>
              <thead>
                <tr>
                  <th>Split at</th>
                  <th>Rule</th>
                  <th>Branches</th>
                </tr>
              </thead>
              <tbody>
                {splits.map((n) => {
                  const rule = params.branchRules[n.id];
                  const fixedAnd = isJunction(n.id) && junctionKind(n.id) === 'and';
                  return (
                    <tr key={n.id}>
                      <td>{nameOf(project, n.id)}</td>
                      <td>
                        {fixedAnd ? (
                          <span className="hint">AND junction: all</span>
                        ) : (
                          <select
                            className="select select--sm"
                            aria-label={`Split rule at ${nameOf(project, n.id)}`}
                            value={rule?.kind ?? ''}
                            onChange={(e) => {
                              const k = e.target.value;
                              setBranch(n.id, k === '' ? null : k === 'exclusive' ? { kind: 'exclusive', weights: Object.fromEntries(n.out.map((r) => [r.id, 1])) } : ({ kind: k } as BranchRule));
                            }}
                          >
                            <option value="">Default</option>
                            <option value="all">All</option>
                            <option value="first">First</option>
                            <option value="exclusive">One, weighted</option>
                          </select>
                        )}
                      </td>
                      <td>
                        {rule?.kind === 'exclusive' && !fixedAnd ? (
                          n.out.map((r) => (
                            <div key={r.id} className="cluster" style={{ flexWrap: 'nowrap', gap: 4 }}>
                              <span className="row__label">{relLabel(r)}</span>
                              <Num hideLabel label={`Weight of ${relLabel(r)}`} value={rule.weights[r.id] ?? 0} min={0} step={0.5} width={64} onChange={(w) => setBranch(n.id, { kind: 'exclusive', weights: { ...rule.weights, [r.id]: w } })} />
                            </div>
                          ))
                        ) : (
                          <span className="hint">{n.out.map(relLabel).join('; ')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {joins.length > 0 && (
          <div className="table-wrap" style={{ maxHeight: 240, marginTop: 8 }}>
            <table className="table table--compact">
              <caption className="visually-hidden">Join rules</caption>
              <thead>
                <tr>
                  <th>Join at</th>
                  <th>Rule</th>
                  <th className="num">Incoming</th>
                </tr>
              </thead>
              <tbody>
                {joins.map((n) => (
                  <tr key={n.id}>
                    <td>{nameOf(project, n.id)}</td>
                    <td>
                      {isJunction(n.id) ? (
                        <span className="hint">{junctionKind(n.id) === 'and' ? 'AND junction: all' : 'OR junction: any'}</span>
                      ) : (
                        <select className="select select--sm" aria-label={`Join rule at ${nameOf(project, n.id)}`} value={params.joinRules[n.id] ?? ''} onChange={(e) => setJoin(n.id, e.target.value as 'all' | 'any' | '')}>
                          <option value="">Default</option>
                          <option value="any">Any</option>
                          <option value="all">All</option>
                        </select>
                      )}
                    </td>
                    <td className="num">{n.inc.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
