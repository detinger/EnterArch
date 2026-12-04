import { useId } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { JUNCTION_TYPE, typeLabel, type Project } from '@enterarch/archimate-core';
import { describeDistribution, mean, type DelaySpec, type Distribution, type EventBounds } from '@enterarch/simulation';

export const nameOf = (project: Project, id: string) => project.elements[id]?.name || (project.elements[id] ? `(unnamed ${typeLabel(project.edition, project.elements[id].type)})` : id);

/** Number input that keeps an empty field visible instead of forcing 0; NaN is reported by validation. */
export function Num({ label, value, onChange, step, min, max, width = 90, hideLabel = false, placeholder }: { label: string; value: number | undefined; onChange: (v: number) => void; step?: number; min?: number; max?: number; width?: number; hideLabel?: boolean; placeholder?: string }) {
  const id = useId();
  const input = (
    <input
      id={id}
      className={`input num${hideLabel ? ' input--sm' : ''}`}
      type="number"
      style={{ width }}
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      aria-label={hideLabel ? label : undefined}
      value={value !== undefined && Number.isFinite(value) ? value : ''}
      onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
    />
  );
  if (hideLabel) return input;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {input}
    </div>
  );
}

/** Optional number: an empty field means "not set". */
export function OptNum({ label, value, onChange, width = 80 }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; width?: number }) {
  return (
    <input
      className="input input--sm num"
      type="number"
      style={{ width }}
      aria-label={label}
      placeholder="—"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
    />
  );
}

export function DelayInput({ label, value, onChange }: { label: string; value: DelaySpec; onChange: (d: DelaySpec) => void }) {
  return (
    <span className="cluster" style={{ flexWrap: 'nowrap', gap: 4 }}>
      <select className="select select--sm" aria-label={`${label}: kind`} value={value.kind} onChange={(e) => onChange(e.target.value === 'fixed' ? { kind: 'fixed', value: value.kind === 'fixed' ? value.value : (value.min + value.max) / 2 } : { kind: 'uniform', min: value.kind === 'fixed' ? value.value * 0.5 : value.min, max: value.kind === 'fixed' ? value.value * 1.5 : value.max })}>
        <option value="fixed">Fixed</option>
        <option value="uniform">Uniform</option>
      </select>
      {value.kind === 'fixed' ? (
        <Num hideLabel label={label} value={value.value} step={0.25} min={0} width={72} onChange={(v) => onChange({ kind: 'fixed', value: v })} />
      ) : (
        <>
          <Num hideLabel label={`${label}: minimum`} value={value.min} step={0.25} min={0} width={64} onChange={(v) => onChange({ ...value, min: v })} />–
          <Num hideLabel label={`${label}: maximum`} value={value.max} step={0.25} min={0} width={64} onChange={(v) => onChange({ ...value, max: v })} />
        </>
      )}
    </span>
  );
}

const DIST_KINDS: { kind: Distribution['kind']; label: string }[] = [
  { kind: 'fixed', label: 'Fixed' },
  { kind: 'uniform', label: 'Uniform' },
  { kind: 'triangular', label: 'Triangular' },
  { kind: 'normal', label: 'Normal' },
  { kind: 'lognormal', label: 'Lognormal' },
  { kind: 'exponential', label: 'Exponential' },
];

/** Switching kind keeps the mean where the new family allows it. */
function convert(d: Distribution, kind: Distribution['kind']): Distribution {
  let m = 1;
  try {
    m = mean(d);
  } catch {
    /* keep 1 */
  }
  if (!Number.isFinite(m) || m <= 0) m = 1;
  const r = (v: number) => Number(v.toPrecision(4));
  switch (kind) {
    case 'fixed':
      return { kind, value: r(m) };
    case 'uniform':
      return { kind, min: r(m * 0.5), max: r(m * 1.5) };
    case 'triangular':
      return { kind, min: r(m * 0.5), mode: r(m), max: r(m * 1.5) };
    case 'normal':
      return { kind, mean: r(m), sd: r(m * 0.2), nonNegative: true };
    case 'lognormal':
      return { kind, mu: r(Math.log(m) - 0.125), sigma: 0.5 };
    case 'exponential':
      return { kind, mean: r(m) };
  }
}

export function DistributionInput({ label, value, onChange }: { label: string; value: Distribution; onChange: (d: Distribution) => void }) {
  let described = '';
  try {
    described = describeDistribution(value);
  } catch {
    described = '';
  }
  const n = (field: string, v: number | undefined, set: (x: number) => Distribution, step = 0.1) => <Num hideLabel label={`${label}: ${field}`} placeholder={field} value={v} step={step} width={68} onChange={(x) => onChange(set(x))} />;
  return (
    <span className="cluster" style={{ flexWrap: 'wrap', gap: 4 }} title={described}>
      <select className="select select--sm" aria-label={`${label}: distribution`} value={value.kind} onChange={(e) => onChange(convert(value, e.target.value as Distribution['kind']))}>
        {DIST_KINDS.map((k) => (
          <option key={k.kind} value={k.kind}>
            {k.label}
          </option>
        ))}
      </select>
      {value.kind === 'fixed' && n('value', value.value, (x) => ({ ...value, value: x }))}
      {value.kind === 'uniform' && (
        <>
          {n('min', value.min, (x) => ({ ...value, min: x }))}
          {n('max', value.max, (x) => ({ ...value, max: x }))}
        </>
      )}
      {value.kind === 'triangular' && (
        <>
          {n('min', value.min, (x) => ({ ...value, min: x }))}
          {n('mode', value.mode, (x) => ({ ...value, mode: x }))}
          {n('max', value.max, (x) => ({ ...value, max: x }))}
        </>
      )}
      {value.kind === 'normal' && (
        <>
          {n('mean', value.mean, (x) => ({ ...value, mean: x }))}
          {n('sd', value.sd, (x) => ({ ...value, sd: x }))}
          <label className="check" title="Negative draws are clamped to 0 (stated in the run's conventions).">
            <input type="checkbox" checked={!!value.nonNegative} onChange={(e) => onChange({ ...value, nonNegative: e.target.checked })} /> ≥ 0
          </label>
        </>
      )}
      {value.kind === 'lognormal' && (
        <>
          {n('mu', value.mu, (x) => ({ ...value, mu: x }))}
          {n('sigma', value.sigma, (x) => ({ ...value, sigma: x }))}
        </>
      )}
      {value.kind === 'exponential' && n('mean', value.mean, (x) => ({ ...value, mean: x }))}
    </span>
  );
}

/** Time bounds, random seed and unit shared by the discrete-event modes. */
export function BoundsFields<T extends EventBounds>({ value, onChange }: { value: T; onChange: (v: T) => void }) {
  return (
    <div className="field-row">
      <Num label="Max time" value={value.maxTime} min={0} onChange={(maxTime) => onChange({ ...value, maxTime })} />
      <Num label="Max events" value={value.maxEvents} min={1} onChange={(maxEvents) => onChange({ ...value, maxEvents })} />
      <Num label="Random seed" value={value.seed} onChange={(seed) => onChange({ ...value, seed })} />
      <div className="field">
        <label htmlFor="sim-unit">Time unit</label>
        <input id="sim-unit" className="input" style={{ width: 80 }} value={value.timeUnit} onChange={(e) => onChange({ ...value, timeUnit: e.target.value })} />
      </div>
    </div>
  );
}

/** Element select limited to some types; empty value means none chosen. */
export function ElementSelect({ project, value, onChange, label, types, exclude = [], placeholder = 'Choose…' }: { project: Project; value: string; onChange: (id: string) => void; label: string; types?: readonly string[]; exclude?: string[]; placeholder?: string }) {
  const options = Object.values(project.elements)
    .filter((e) => e.type !== JUNCTION_TYPE && (!types || types.includes(e.type)) && !exclude.includes(e.id))
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
  return (
    <select className="select select--sm" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((e) => (
        <option key={e.id} value={e.id}>
          {e.name || '(unnamed)'} — {typeLabel(project.edition, e.type)}
        </option>
      ))}
    </select>
  );
}

/** Ordered list of element ids with move up/down and remove, plus an add select. */
export function OrderedIds({ project, ids, onChange, label, types, describe }: { project: Project; ids: string[]; onChange: (ids: string[]) => void; label: string; types?: readonly string[]; describe?: (id: string, index: number) => string }) {
  const move = (i: number, d: number) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className="field">
      <span className="field__label">{label}</span>
      <ol className="ordered-ids">
        {ids.map((id, i) => (
          <li key={id}>
            <span className="row__label">
              {nameOf(project, id)}
              {describe && <span className="muted"> · {describe(id, i)}</span>}
            </span>
            <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Move ${nameOf(project, id)} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp size={14} />
            </button>
            <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Move ${nameOf(project, id)} down`} disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown size={14} />
            </button>
            <button type="button" className="btn btn--icon btn--sm btn--ghost" aria-label={`Remove ${nameOf(project, id)}`} onClick={() => onChange(ids.filter((x) => x !== id))}>
              <X size={14} />
            </button>
          </li>
        ))}
      </ol>
      <ElementSelect project={project} label={`${label}: add`} value="" types={types} exclude={ids} placeholder="Add…" onChange={(id) => id && onChange([...ids, id])} />
    </div>
  );
}

/** Comma-separated number list. */
export function NumberList({ label, value, onChange, hint }: { label: string; value: number[]; onChange: (v: number[]) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        defaultValue={value.join(', ')}
        onBlur={(e) =>
          onChange(
            e.target.value
              .split(/[,;\s]+/)
              .filter(Boolean)
              .map(Number),
          )
        }
      />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
