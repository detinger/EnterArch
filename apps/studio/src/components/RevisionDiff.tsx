import { useState } from 'react';
import { typeLabel, type EditionId, type FieldChange, type ProjectDiff } from '@enterarch/archimate-core';

const CHANGE_BADGE = { added: 'badge--primary', removed: '', changed: 'badge--accent' } as const;
const LIMIT = 200;

function show(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 79)}…` : value;
  const text = JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

function Fields({ fields }: { fields: FieldChange[] }) {
  if (!fields.length) return null;
  return (
    <ul className="compact-list diff__fields">
      {fields.map((f) => (
        <li key={f.field}>
          <span className="muted">{f.field}:</span> <del>{show(f.before)}</del> → <ins>{show(f.after)}</ins>
        </li>
      ))}
    </ul>
  );
}

/**
 * Structured comparison of two project snapshots (PLAN.md 2.7, 2.13): counts first, then the
 * concept, view, scenario and project-level changes with field-level before/after values.
 */
export function RevisionDiff({ diff, edition, fromLabel, toLabel }: { diff: ProjectDiff; edition: EditionId; fromLabel: string; toLabel: string }) {
  const [all, setAll] = useState(false);
  if (diff.identical) {
    return (
      <p className="hint" data-testid="revision-diff">
        {fromLabel} and {toLabel} have the same concepts, views and scenarios.
      </p>
    );
  }
  const concepts = all ? diff.concepts : diff.concepts.slice(0, LIMIT);
  const { added, removed, changed, views, scenarios } = diff.counts;
  return (
    <div className="diff stack stack--sm" data-testid="revision-diff">
      <p className="diff__summary">
        <strong>
          {fromLabel} → {toLabel}:
        </strong>{' '}
        {added} added, {removed} removed, {changed} changed concepts · {views} views changed · {scenarios} scenarios changed
      </p>
      {diff.project.length > 0 && (
        <div>
          <strong>Project</strong>
          <Fields fields={diff.project} />
        </div>
      )}
      {diff.concepts.length > 0 && (
        <div className="table-wrap" style={{ maxHeight: 320 }}>
          <table className="table table--compact">
            <caption className="visually-hidden">Concept changes</caption>
            <thead>
              <tr>
                <th>Change</th>
                <th>Concept</th>
                <th>Type</th>
                <th>Fields</th>
              </tr>
            </thead>
            <tbody>
              {concepts.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className={`badge ${CHANGE_BADGE[c.change]}`}>{c.change}</span>
                  </td>
                  <td>
                    {c.label}
                    <div className="muted mono">{c.id}</div>
                  </td>
                  <td>{typeLabel(edition, c.type)}</td>
                  <td>
                    <Fields fields={c.fields} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {diff.concepts.length > LIMIT && !all && (
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setAll(true)}>
          Show all {diff.concepts.length} concept changes
        </button>
      )}
      {diff.views.length > 0 && (
        <div>
          <strong>Views</strong>
          <ul className="compact-list">
            {diff.views.map((v) => {
              const parts = [
                v.nodesAdded && `${v.nodesAdded} shapes added`,
                v.nodesRemoved && `${v.nodesRemoved} removed`,
                v.nodesMoved && `${v.nodesMoved} moved or resized`,
                v.nodesRestyled && `${v.nodesRestyled} restyled or (un)locked`,
                v.connectionsAdded && `${v.connectionsAdded} connections added`,
                v.connectionsRemoved && `${v.connectionsRemoved} connections removed`,
                v.connectionsRerouted && `${v.connectionsRerouted} rerouted`,
                ...v.fields.map((f) => `${f.field} changed`),
              ].filter(Boolean);
              return (
                <li key={v.id}>
                  <span className={`badge ${CHANGE_BADGE[v.change]}`}>{v.change}</span> {v.name || '(unnamed view)'}
                  {parts.length > 0 && <span className="muted"> — {parts.join(', ')}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {diff.scenarios.length > 0 && (
        <div>
          <strong>Scenarios</strong>
          <ul className="compact-list">
            {diff.scenarios.map((s) => (
              <li key={s.id}>
                <span className={`badge ${CHANGE_BADGE[s.change]}`}>{s.change}</span> {s.name || s.id}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
