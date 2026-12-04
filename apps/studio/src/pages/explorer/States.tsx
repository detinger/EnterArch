import { useMemo, useState } from 'react';
import { ArrowRightLeft, Info, Shapes } from 'lucide-react';
import { typeLabel, type Project } from '@enterarch/archimate-core';
import { STATE_MEMBERSHIP, STATE_MEMBERSHIP_NOTE, compareStates, plateaus } from '@enterarch/analysis';
import { useStudio } from '../../state/store.ts';
import { Evidence } from './Evidence.tsx';

/** Architecture-state comparison (PLAN.md 2.5) under the documented membership convention. */
export function States({ project, onShowState }: { project: Project; onShowState: (plateauId: string) => void }) {
  const select = useStudio((s) => s.select);
  const selection = useStudio((s) => s.selection.conceptIds);
  const ids = useMemo(() => plateaus(project), [project]);
  const [a, setA] = useState(ids[0] ?? '');
  const [b, setB] = useState(ids[1] ?? ids[0] ?? '');
  const [group, setGroup] = useState<'onlyA' | 'both' | 'onlyB' | null>(null);
  const cmp = useMemo(() => (a && b ? compareStates(project, a, b) : null), [project, a, b]);
  const name = (id: string) => project.elements[id]?.name || '(unnamed)';

  if (ids.length === 0) {
    return (
      <div className="callout">
        <Info aria-hidden="true" />
        <div>
          This model has no plateaus. Add plateaus and relate them to their elements by {STATE_MEMBERSHIP.join(' or ')} (plateau as source) to compare architecture states.
        </div>
      </div>
    );
  }

  const columns: { id: 'onlyA' | 'both' | 'onlyB'; title: string; list: string[] }[] = cmp
    ? [
        { id: 'onlyA', title: `Only in ${name(a)}`, list: cmp.onlyA },
        { id: 'both', title: 'In both', list: cmp.both },
        { id: 'onlyB', title: `Only in ${name(b)}`, list: cmp.onlyB },
      ]
    : [];

  return (
    <div className="explorer">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div className="cluster" style={{ alignItems: 'end' }}>
            <div className="field">
              <label htmlFor="st-a">State A</label>
              <select id="st-a" className="select" value={a} onChange={(e) => setA(e.target.value)}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {name(id)}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn btn--sm btn--ghost" aria-label="Swap states" onClick={() => (setA(b), setB(a))}>
              <ArrowRightLeft size={14} />
            </button>
            <div className="field">
              <label htmlFor="st-b">State B</label>
              <select id="st-b" className="select" value={b} onChange={(e) => setB(e.target.value)}>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {name(id)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="hint">{STATE_MEMBERSHIP_NOTE}</p>
          <div className="cluster">
            {[a, b]
              .filter((id, i, arr) => id && arr.indexOf(id) === i)
              .map((id) => (
                <button key={id} type="button" className="btn btn--sm" onClick={() => onShowState(id)}>
                  <Shapes size={14} /> Show {name(id)} as a generated view
                </button>
              ))}
          </div>
        </section>

        {cmp && cmp.unknown.length > 0 && (
          <div className="callout callout--warning">
            <Info aria-hidden="true" />
            <div>Not a plateau in this model: {cmp.unknown.join(', ')}.</div>
          </div>
        )}
        {cmp && a === b && <p className="hint">Both sides name the same plateau; choose two different states to see differences.</p>}

        <div className="state-compare">
          {columns.map((c) => (
            <section key={c.id} className={`card state-compare__col${group === c.id ? ' is-active' : ''}`} aria-label={c.title}>
              <div className="card__title">
                <h3>{c.title}</h3>
                <button type="button" className="badge num link-btn" onClick={() => setGroup(c.id)} aria-pressed={group === c.id} aria-label={`List ${c.list.length} elements: ${c.title}`}>
                  {c.list.length}
                </button>
              </div>
              {c.list.length === 0 ? (
                <p className="muted">None.</p>
              ) : (
                <ul className="row-list" style={{ maxHeight: 360, overflowY: 'auto' }}>
                  {c.list.map((id) => (
                    <li key={id}>
                      <button type="button" className={`row row--interactive${selection.includes(id) ? ' row--selected' : ''}`} aria-pressed={selection.includes(id)} onClick={() => select([id], 'explorer')}>
                        <span className="row__label">{name(id)}</span>
                        <span className="row__meta">{typeLabel(project.edition, project.elements[id].type)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </div>
      <Evidence
        project={project}
        ids={group && cmp ? cmp[group] : []}
        title={group ? (columns.find((c) => c.id === group)?.title ?? 'Evidence') : 'Evidence'}
        empty="Activate a count to list that group here, or pick an element in a column."
      />
    </div>
  );
}
