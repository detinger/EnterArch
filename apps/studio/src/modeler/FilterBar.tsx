import { useMemo } from 'react';
import { X } from 'lucide-react';
import { getEdition, type DomainId, type PropertyFilter, type Project } from '@enterarch/archimate-core';
import { plateaus, propertyKeys } from '@enterarch/analysis';
import type { FilterResult, HiddenNodeReason, ViewFilter } from '@enterarch/archimate-views';

const REASON_LABELS: Record<HiddenNodeReason, string> = {
  domain: 'domain',
  aspect: 'aspect',
  'element-type': 'element type',
  text: 'text',
  property: 'property',
  'architecture-state': 'architecture state',
  'dependency-depth': 'dependency depth',
};

const OPS: { id: PropertyFilter['op']; label: string; needsValue: boolean }[] = [
  { id: 'exists', label: 'has a value', needsValue: false },
  { id: 'missing', label: 'has no value', needsValue: false },
  { id: 'eq', label: '=', needsValue: true },
  { id: 'neq', label: '≠', needsValue: true },
  { id: 'gt', label: '>', needsValue: true },
  { id: 'gte', label: '≥', needsValue: true },
  { id: 'lt', label: '<', needsValue: true },
  { id: 'lte', label: '≤', needsValue: true },
  { id: 'contains', label: 'contains', needsValue: true },
];

/**
 * View filter (PLAN.md 2.4, 2.8): hides occurrences in the canvas without changing the
 * view or the model, and says why each hidden item is hidden. Not saved with the view.
 */
export function FilterBar({
  project,
  filter,
  result,
  totalNodes,
  totalConnections,
  selectedElementIds,
  onChange,
  onClose,
}: {
  project: Project;
  filter: ViewFilter;
  result: FilterResult | null;
  totalNodes: number;
  totalConnections: number;
  selectedElementIds: string[];
  onChange: (f: ViewFilter) => void;
  onClose: () => void;
}) {
  const edition = getEdition(project.edition);
  const keys = useMemo(() => propertyKeys(project), [project]);
  const plateauIds = useMemo(() => plateaus(project), [project]);
  const prop = filter.properties?.[0];
  const op = OPS.find((o) => o.id === prop?.op);
  const set = (patch: Partial<ViewFilter>) => onChange({ ...filter, ...patch });
  const toggleDomain = (d: DomainId) => {
    const cur = filter.domains ?? [];
    const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
    set({ domains: next.length ? next : undefined });
  };
  const setProp = (p: Partial<PropertyFilter> | null) => {
    if (!p) return set({ properties: undefined });
    const merged = { key: prop?.key ?? keys[0]?.key ?? '', op: prop?.op ?? 'exists', value: prop?.value, ...p } as PropertyFilter;
    set({ properties: merged.key ? [merged] : undefined });
  };

  const reasons = useMemo(() => {
    const m = new Map<HiddenNodeReason, number>();
    for (const h of result?.hiddenNodes ?? []) m.set(h.reason, (m.get(h.reason) ?? 0) + 1);
    return [...m.entries()];
  }, [result]);
  const typeHidden = result?.hiddenConnections.filter((c) => c.reason === 'relationship-type').length ?? 0;
  const endHidden = result?.hiddenConnections.filter((c) => c.reason === 'endpoint-hidden').length ?? 0;
  const visibleNodes = result ? result.visibleNodeIds.size : totalNodes;
  const visibleConnections = result ? result.visibleConnectionIds.size : totalConnections;

  return (
    <div className="modeler__filterbar" role="region" aria-label="View filter">
      <div className="filterbar__row">
        <input className="input input--sm" type="search" style={{ width: 180 }} placeholder="Name, id or type" aria-label="Filter by text" value={filter.text ?? ''} onChange={(e) => set({ text: e.target.value || undefined })} />
        <span className="filterbar__group" role="group" aria-label="Domains">
          {edition.domains.map((d) => (
            <button key={d.id} type="button" className="chip chip--sm" aria-pressed={filter.domains?.includes(d.id) ?? false} onClick={() => toggleDomain(d.id)}>
              {d.name}
            </button>
          ))}
        </span>
      </div>
      <div className="filterbar__row">
        <span className="filterbar__group">
          <label className="hint" htmlFor="flt-prop">
            Property
          </label>
          <select id="flt-prop" className="select select--sm" value={prop?.key ?? ''} onChange={(e) => setProp(e.target.value ? { key: e.target.value } : null)}>
            <option value="">Any</option>
            {keys.map((k) => (
              <option key={k.key} value={k.key}>
                {k.key}
                {k.units.length ? ` (${k.units.join(', ')})` : ''}
              </option>
            ))}
          </select>
          {prop && (
            <>
              <select className="select select--sm" aria-label="Property condition" value={prop.op} onChange={(e) => setProp({ op: e.target.value as PropertyFilter['op'] })}>
                {OPS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              {op?.needsValue && <input className="input input--sm" style={{ width: 90 }} aria-label="Property value" value={prop.value ?? ''} onChange={(e) => setProp({ value: e.target.value })} />}
            </>
          )}
        </span>
        {plateauIds.length > 0 && (
          <span className="filterbar__group">
            <label className="hint" htmlFor="flt-state">
              State
            </label>
            <select id="flt-state" className="select select--sm" value={filter.architectureState ?? ''} onChange={(e) => set({ architectureState: e.target.value || undefined })}>
              <option value="">Any</option>
              {plateauIds.map((id) => (
                <option key={id} value={id}>
                  {project.elements[id]?.name || id}
                </option>
              ))}
            </select>
          </span>
        )}
        <span className="filterbar__group">
          {filter.focus ? (
            <>
              <span className="hint">
                Within
                <input
                  className="input input--sm num"
                  type="number"
                  min={0}
                  max={10}
                  style={{ width: 52, margin: '0 4px' }}
                  aria-label="Dependency depth"
                  value={filter.focus.depth}
                  onChange={(e) => set({ focus: { ...filter.focus!, depth: Math.max(0, Math.min(10, Number(e.target.value) || 0)) } })}
                />
                steps
              </span>
              <select className="select select--sm" aria-label="Dependency direction" value={filter.focus.direction} onChange={(e) => set({ focus: { ...filter.focus!, direction: e.target.value as 'downstream' | 'upstream' | 'both' } })}>
                <option value="downstream">downstream</option>
                <option value="upstream">upstream</option>
                <option value="both">both ways</option>
              </select>
              <span className="hint">of {filter.focus.elementIds.map((id) => project.elements[id]?.name || id).join(', ')}</span>
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => set({ focus: undefined })}>
                Remove
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--sm" disabled={selectedElementIds.length === 0} onClick={() => set({ focus: { elementIds: selectedElementIds, direction: 'both', depth: 1 } })} title="Keep only what is within a number of steps of the selected elements (impact traversal policy)">
              Focus on selection
            </button>
          )}
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => onChange({})} disabled={Object.keys(filter).length === 0}>
          Clear
        </button>
        <button type="button" className="btn btn--icon btn--sm btn--ghost" onClick={onClose} aria-label="Close filter (show everything)" title="Close filter (show everything)">
          <X size={14} />
        </button>
      </div>
      <p className="filterbar__summary" aria-live="polite">
        <span className="num">
          {visibleNodes} of {totalNodes}
        </span>{' '}
        elements and{' '}
        <span className="num">
          {visibleConnections} of {totalConnections}
        </span>{' '}
        relationships shown.
        {reasons.length > 0 && ` Hidden by ${reasons.map(([r, n]) => `${REASON_LABELS[r]} (${n})`).join(', ')}.`}
        {typeHidden + endHidden > 0 && ` Relationships hidden: ${[typeHidden ? `${typeHidden} by type` : '', endHidden ? `${endHidden} because an end is hidden` : ''].filter(Boolean).join(', ')}.`} The view and model are unchanged.
      </p>
      {(result?.warnings?.length ?? 0) > 0 && (
        <ul className="filterbar__warnings" aria-label="Filter warnings">
          {result!.warnings!.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
