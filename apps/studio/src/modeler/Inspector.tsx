import { useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, Info, Lightbulb, Plus, TriangleAlert, X } from 'lucide-react';
import {
  ASPECT_LABELS,
  JUNCTION_TYPE,
  elementType,
  getEdition,
  incidentRelationships,
  legacy32TypeFor,
  occurrencesOf,
  relationshipType,
  typeLabel,
  updateElement,
  updateNode,
  updateRelationship,
  updateView,
  type DomainId,
  type Element,
  type Project,
  type Property,
  type Relationship,
  type View,
} from '@enterarch/archimate-core';
import { ELEMENT_NOTATION_4, RELATIONSHIP_NOTATION_4, relationshipEnds } from '@enterarch/archimate-notation';
import { checkRelationship, connectFromOptions, connectToOptions, countBySeverity, type Diagnostic, type Repair } from '@enterarch/archimate-rules';
import { TypePreview } from '@enterarch/archimate-renderer';
import { useStudio } from '../state/store.ts';
import { useNotationTheme } from '../lib/util.ts';

export type InspectorTab = 'properties' | 'relationships' | 'validation' | 'reference';

function CommitInput({ value, onCommit, label, id, multiline, placeholder, mono }: { value: string; onCommit: (v: string) => void; label: string; id: string; multiline?: boolean; placeholder?: string; mono?: boolean }) {
  const [v, setV] = useState(value);
  const commit = () => v !== value && onCommit(v);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} className="textarea" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={commit} rows={5} />
      ) : (
        <input
          id={id}
          className={`input${mono ? ' mono' : ''}`}
          value={v}
          placeholder={placeholder}
          onChange={(e) => setV(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setV(value);
          }}
        />
      )}
    </div>
  );
}

function PropertiesEditor({ properties, onChange }: { properties: Property[]; onChange: (p: Property[]) => void }) {
  const [rows, setRows] = useState(properties);
  const save = (next: Property[]) => {
    setRows(next);
    onChange(next.filter((r) => r.key.trim()));
  };
  return (
    <div className="field">
      <span className="field__label">Properties</span>
      {rows.map((r, i) => (
        <div key={i} className="prop-row">
          <input className="input input--sm" aria-label="Property key" placeholder="key" value={r.key} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} onBlur={() => save(rows)} />
          <input className="input input--sm" aria-label="Property value" placeholder="value" value={r.value} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} onBlur={() => save(rows)} />
          <input className="input input--sm" aria-label="Unit" placeholder="unit" value={r.unit ?? ''} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, unit: e.target.value || undefined } : x)))} onBlur={() => save(rows)} />
          <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label={`Remove property ${r.key}`} onClick={() => save(rows.filter((_, j) => j !== i))}>
            <X size={14} />
          </button>
        </div>
      ))}
      <button type="button" className="btn btn--sm" onClick={() => setRows([...rows, { key: '', value: '' }])}>
        <Plus size={14} /> Add property
      </button>
      <span className="hint">Numeric values with units can be used by analysis overlays.</span>
    </div>
  );
}

const DOMAIN_CONTEXTS: DomainId[] = ['business', 'application', 'technology', 'strategy', 'motivation', 'implementation-migration'];

function ElementProperties({ project, element, view }: { project: Project; element: Element; view: View }) {
  const commit = useStudio((s) => s.commit);
  const select = useStudio((s) => s.select);
  const setActiveView = useStudio((s) => s.setActiveView);
  const def = elementType(project.edition, element.type);
  const edition = getEdition(project.edition);
  /** ArchiMate 3.2 name, as Archi shows it and as Export for Archi writes it. */
  const legacy = legacy32TypeFor(element);
  const occ = occurrencesOf(project, element.id);
  const nodeHere = view.nodes.find((n) => n.conceptId === element.id);
  const set = (label: string, patch: Partial<Element>) => commit(label, (p) => updateElement(p, element.id, patch));
  return (
    <div key={element.id}>
      {element.type !== JUNCTION_TYPE && <CommitInput id="el-name" label="Name" value={element.name} onCommit={(name) => set('Rename element', { name })} />}
      <div className="kv">
        <span>Type</span>
        <span>{element.type === JUNCTION_TYPE ? 'Junction' : def?.name ?? `Unsupported (${element.type})`}</span>
        <span>Domain</span>
        <span>{def ? edition.domains.find((d) => d.id === def.domain)?.name : '—'}</span>
        <span>Aspect</span>
        <span>{def ? ASPECT_LABELS[def.aspect] : '—'}</span>
        <span>In Archi (3.2)</span>
        <span title={legacy?.note} data-testid="archi-type">
          {legacy ? legacy.name : 'No 3.2 type'}
          {legacy && (legacy.kind === 'defaulted' || legacy.kind === 'approximated') && (
            <span className="badge badge--warning" style={{ marginLeft: 6 }}>
              {legacy.kind === 'defaulted' ? 'layer assumed' : 'nearest type'}
            </span>
          )}
        </span>
        <span>ID</span>
        <span className="mono">{element.id}</span>
      </div>
      {legacy && legacy.kind !== 'same' && <p className="hint">{legacy.note}</p>}
      {def?.acceptsDomainContext && (
        <div className="field">
          <label htmlFor="el-ctx">Domain context</label>
          <select id="el-ctx" className="select" value={element.domainContext ?? ''} onChange={(e) => set('Set domain context', { domainContext: (e.target.value || undefined) as DomainId | undefined })}>
            <option value="">Not declared (Common Domain)</option>
            {DOMAIN_CONTEXTS.map((d) => (
              <option key={d} value={d}>
                {edition.domains.find((x) => x.id === d)?.name}
              </option>
            ))}
          </select>
          <span className="hint">Common Domain types can declare where an instance is used. It drives projections and fill colour, not legality.</span>
        </div>
      )}
      {element.type === JUNCTION_TYPE && (
        <div className="field">
          <label htmlFor="el-junction">Junction type</label>
          <select id="el-junction" className="select" value={element.junctionType ?? 'and'} onChange={(e) => set('Change junction type', { junctionType: e.target.value as 'and' | 'or' })}>
            <option value="and">And</option>
            <option value="or">Or</option>
          </select>
        </div>
      )}
      {element.type !== JUNCTION_TYPE && (
        <CommitInput id="el-spec" label="Specialization (optional)" value={element.specialization ?? ''} placeholder="e.g. Contract" onCommit={(v) => set('Set specialization', { specialization: v.trim() || undefined })} />
      )}
      <CommitInput id="el-doc" label="Documentation" multiline value={element.documentation} onCommit={(documentation) => set('Edit documentation', { documentation })} />
      <PropertiesEditor key={`props-${element.id}`} properties={element.properties} onChange={(properties) => set('Edit properties', { properties })} />
      {nodeHere && element.type !== JUNCTION_TYPE && ELEMENT_NOTATION_4[element.type]?.variants.includes('icon') && (
        <div className="field">
          <label htmlFor="el-variant">Representation in this view</label>
          <select id="el-variant" className="select" value={nodeHere.variant} onChange={(e) => commit('Change representation', (p) => updateNode(p, view.id, nodeHere.id, { variant: e.target.value as 'box' | 'icon' }))}>
            <option value="box">Box with icon</option>
            <option value="icon">Icon</option>
          </select>
          <span className="hint">Both variants are unresolved placeholders pending C260 review.</span>
        </div>
      )}
      {nodeHere && (
        <label className="check">
          <input type="checkbox" checked={nodeHere.locked} onChange={(e) => commit(e.target.checked ? 'Lock position' : 'Unlock position', (p) => updateNode(p, view.id, nodeHere.id, { locked: e.target.checked }))} />
          Lock position (arrange and drag keep it in place)
        </label>
      )}
      <h4 style={{ marginTop: 16 }}>Appears in</h4>
      <ul className="row-list">
        {occ.map((o) => (
          <li key={o.viewId}>
            <button type="button" className="row row--interactive" onClick={() => (setActiveView(o.viewId), select([element.id], 'inspector'))}>
              <span className="row__label">{o.viewName}</span>
              <span className="row__meta">×{o.count}</span>
            </button>
          </li>
        ))}
        {occ.length === 0 && <li className="hint">Not shown in any view.</li>}
      </ul>
    </div>
  );
}

function describeEnd(end: string): string {
  const m: Record<string, string> = {
    none: 'no marker',
    'diamond-filled': 'filled diamond',
    'diamond-open': 'hollow diamond',
    dot: 'small dot',
    'arrow-filled': 'filled arrowhead',
    'arrow-open': 'open arrowhead',
    'arrow-small-open': 'small open arrowhead',
    'triangle-open': 'hollow triangle',
    'half-arrow': 'half arrowhead',
  };
  return m[end] ?? end;
}

function RelationshipProperties({ project, rel }: { project: Project; rel: Relationship }) {
  const commit = useStudio((s) => s.commit);
  const select = useStudio((s) => s.select);
  const edition = project.edition;
  const def = relationshipType(edition, rel.type)!;
  const s = project.elements[rel.source];
  const t = project.elements[rel.target];
  const check = s && t ? checkRelationship(edition, s.type, rel.type, t.type) : null;
  const ends = relationshipEnds(rel.type, { accessMode: rel.accessMode, directed: rel.directed });
  const set = (label: string, patch: Partial<Relationship>) => commit(label, (p) => updateRelationship(p, rel.id, patch));
  const nm = (e?: Element) => (e ? e.name || typeLabel(edition, e.type) : 'missing');
  return (
    <div key={rel.id}>
      <p className="rel-reading">{def.reading.replace('{source}', nm(s)).replace('{target}', nm(t))}.</p>
      <div className="kv">
        <span>Type</span>
        <span>{def.name}</span>
        <span>Source</span>
        <button type="button" className="link-btn" onClick={() => select([rel.source], 'inspector')}>
          {nm(s)}
        </button>
        <span>Target</span>
        <button type="button" className="link-btn" onClick={() => select([rel.target], 'inspector')}>
          {nm(t)}
        </button>
        <span>ID</span>
        <span className="mono">{rel.id}</span>
        <span>Drawn as</span>
        <span>
          {ends.dash ? 'dashed/dotted' : 'solid'} line; source end: {describeEnd(ends.sourceEnd)}; target end: {describeEnd(ends.targetEnd)} <span className="badge badge--warning">unresolved</span>
        </span>
      </div>
      <p className="hint">{def.meaning}</p>
      {check && (
        <div className={`callout${check.allowed ? '' : ' callout--error'}`} style={{ marginBottom: 12 }}>
          {check.allowed ? <Info aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
          <div>
            <div>
              {check.allowed ? 'Permitted by ' : 'Not permitted. '}
              {check.rules.map((r) => (
                <code key={r.id} title={r.explanation}>
                  {r.id}{' '}
                </code>
              ))}
              {check.basis === 'derived-eligible' && <span className="badge">derived</span>} <span className="badge badge--warning">{check.status}</span>
            </div>
            <div className="hint">{check.reason}</div>
          </div>
        </div>
      )}
      <CommitInput id="rel-name" label="Name (optional)" value={rel.name} onCommit={(name) => set('Rename relationship', { name })} />
      {rel.type === 'access' && (
        <div className="field">
          <label htmlFor="rel-access">Access mode</label>
          <select id="rel-access" className="select" value={rel.accessMode ?? 'access'} onChange={(e) => set('Change access mode', { accessMode: e.target.value as Relationship['accessMode'] })}>
            <option value="write">Write</option>
            <option value="read">Read</option>
            <option value="readwrite">Read/write</option>
            <option value="access">Access (unspecified)</option>
          </select>
        </div>
      )}
      {rel.type === 'influence' && (
        <CommitInput id="rel-strength" label="Influence strength" placeholder="e.g. +, ++, -, 5" value={rel.influenceStrength ?? ''} onCommit={(v) => set('Set influence strength', { influenceStrength: v.trim() || undefined })} />
      )}
      {rel.type === 'association' && (
        <label className="check" style={{ marginBottom: 12 }}>
          <input type="checkbox" checked={Boolean(rel.directed)} onChange={(e) => set('Toggle directed association', { directed: e.target.checked || undefined })} /> Directed association
        </label>
      )}
      <div className="field-row">
        <CommitInput id="rel-smult" label="Source multiplicity" placeholder="e.g. 1..*" mono value={rel.sourceMultiplicity ?? ''} onCommit={(v) => set('Set multiplicity', { sourceMultiplicity: v.trim() || undefined })} />
        <CommitInput id="rel-tmult" label="Target multiplicity" placeholder="e.g. 0..1" mono value={rel.targetMultiplicity ?? ''} onCommit={(v) => set('Set multiplicity', { targetMultiplicity: v.trim() || undefined })} />
      </div>
      <CommitInput id="rel-doc" label="Documentation" multiline value={rel.documentation} onCommit={(documentation) => set('Edit documentation', { documentation })} />
    </div>
  );
}

function ViewProperties({ project, view }: { project: Project; view: View }) {
  const commit = useStudio((s) => s.commit);
  return (
    <div key={view.id}>
      <p className="hint">Nothing selected. These are the properties of the current view.</p>
      <CommitInput id="view-name" label="View name" value={view.name} onCommit={(name) => commit('Rename view', (p) => updateView(p, view.id, { name: name.trim() || view.name }))} />
      <CommitInput id="view-vp" label="Viewpoint / concern (EnterArch, free text)" value={view.viewpoint ?? ''} onCommit={(viewpoint) => commit('Set viewpoint', (p) => updateView(p, view.id, { viewpoint: viewpoint.trim() || undefined }))} />
      <CommitInput id="view-doc" label="Documentation" multiline value={view.documentation} onCommit={(documentation) => commit('Edit view documentation', (p) => updateView(p, view.id, { documentation }))} />
      <div className="kv">
        <span>Elements shown</span>
        <span className="num">{view.nodes.length}</span>
        <span>Connections shown</span>
        <span className="num">{view.connections.length}</span>
        <span>Model elements</span>
        <span className="num">{Object.keys(project.elements).length}</span>
      </div>
    </div>
  );
}

function RelationshipsTab({ project, conceptId }: { project: Project; conceptId?: string }) {
  const select = useStudio((s) => s.select);
  if (!conceptId || !project.elements[conceptId]) return <p className="hint">Select an element to list its relationships.</p>;
  const rels = incidentRelationships(project, conceptId);
  const nm = (id: string) => project.elements[id]?.name || typeLabel(project.edition, project.elements[id]?.type ?? '');
  const groups = [
    { title: 'Outgoing', items: rels.filter((r) => r.source === conceptId) },
    { title: 'Incoming', items: rels.filter((r) => r.target === conceptId) },
  ];
  return (
    <>
      {groups.map((g) => (
        <section key={g.title}>
          <h4>
            {g.title} ({g.items.length})
          </h4>
          <ul className="row-list">
            {g.items.map((r) => (
              <li key={r.id}>
                <button type="button" className="row row--interactive" onClick={() => select([r.id], 'inspector')}>
                  <span className="badge">{typeLabel(project.edition, r.type)}</span>
                  <span className="row__label">{g.title === 'Outgoing' ? nm(r.target) : nm(r.source)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

const SEV_ICON = { error: CircleAlert, warning: TriangleAlert, recommendation: Lightbulb, info: Info };

export function DiagnosticRow({ d, onRepair, onFocus }: { d: Diagnostic; onRepair: (r: Repair) => void; onFocus: (ids: string[]) => void }) {
  const Icon = SEV_ICON[d.severity];
  return (
    <li className={`vrow vrow--${d.severity}`}>
      <Icon className="vrow__icon" aria-label={d.severity} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="vrow__title">
          {d.title} <code className="subtle">{d.code}</code>
        </div>
        <div>{d.message}</div>
        <div className="cluster" style={{ marginTop: 6 }}>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => onFocus(d.affected)}>
            Select affected
          </button>
          {d.repairs.map((r, i) => (
            <button key={i} type="button" className="btn btn--sm" onClick={() => onRepair(r)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
    </li>
  );
}

function ReferenceTab({ project, typeId }: { project: Project; typeId?: string }) {
  const theme = useNotationTheme();
  if (!typeId) return <p className="hint">Select an element or relationship to see its reference entry.</p>;
  const edition = getEdition(project.edition);
  const rdef = relationshipType(project.edition, typeId);
  if (rdef) {
    const n = RELATIONSHIP_NOTATION_4[rdef.id];
    return (
      <div>
        <h3>{rdef.name}</h3>
        <p>{rdef.meaning}</p>
        <div className="kv">
          <span>Category</span>
          <span>{rdef.category}</span>
          <span>Status</span>
          <span>
            <span className="badge badge--warning">{rdef.status}</span> notation <span className="badge badge--warning">{n.status}</span>
          </span>
        </div>
        {rdef.note && <p className="hint">{rdef.note}</p>}
        <Sources sources={rdef.sources} />
      </div>
    );
  }
  const def = elementType(project.edition, typeId);
  if (!def) return <p className="hint">No reference entry for this type in {edition.name}.</p>;
  const notation = ELEMENT_NOTATION_4[typeId];
  const outgoing = connectFromOptions(project.edition, typeId);
  const incoming = connectToOptions(project.edition, typeId);
  return (
    <div>
      <div className="cluster">
        <TypePreview typeId={typeId} theme={theme} size={54} />
        <div>
          <h3 style={{ margin: 0 }}>{def.name}</h3>
          <span className="subtle">
            {edition.domains.find((d) => d.id === def.domain)?.name} · {ASPECT_LABELS[def.aspect]}
          </span>
        </div>
      </div>
      <p style={{ marginTop: 10 }}>{def.meaning}</p>
      <div className="kv">
        <span>Edition</span>
        <span>
          {edition.name} ({edition.document})
        </span>
        <span>Inventory</span>
        <span>
          <span className="badge badge--warning">{def.status}</span>
        </span>
        <span>Notation</span>
        <span>
          <span className="badge badge--warning">{notation?.status ?? 'unresolved'}</span> {notation?.note}
        </span>
        {def.aliases.length > 0 && (
          <>
            <span>Also known as</span>
            <span>{def.aliases.join(', ')}</span>
          </>
        )}
      </div>
      <h4>Outgoing options</h4>
      <ul className="compact-list">
        {outgoing.map((o) => (
          <li key={o.relationship}>
            <strong>{typeLabel(project.edition, o.relationship)}</strong> → {o.types.map((t) => typeLabel(project.edition, t.typeId)).join(', ')}
          </li>
        ))}
      </ul>
      <h4>Incoming options</h4>
      <ul className="compact-list">
        {incoming.map((o) => (
          <li key={o.relationship}>
            {o.types.map((t) => typeLabel(project.edition, t.typeId)).join(', ')} → <strong>{typeLabel(project.edition, o.relationship)}</strong>
          </li>
        ))}
      </ul>
      <p className="hint">Association is permitted between any two concepts and is omitted above. Options come from the provisional rules package.</p>
      <Sources sources={def.sources} />
    </div>
  );
}

export function Sources({ sources }: { sources: { kind: string; title: string; url?: string; note?: string; locator?: string }[] }) {
  return (
    <>
      <h4>Sources</h4>
      <ul className="compact-list">
        {sources.map((s, i) => (
          <li key={i}>
            <span className="badge">{s.kind}</span>{' '}
            {s.url ? (
              <a href={s.url} target="_blank" rel="noreferrer noopener">
                {s.title}
              </a>
            ) : (
              s.title
            )}
            {s.locator && <> — {s.locator}</>}
            {s.note && <div className="hint">{s.note}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Inspector(props: {
  project: Project;
  view: View;
  selectedIds: string[];
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  diagnostics: Diagnostic[];
  onRepair: (r: Repair) => void;
}) {
  const { project, view, selectedIds } = props;
  const select = useStudio((s) => s.select);
  const [scope, setScope] = useState<'selection' | 'all'>('all');
  const single = selectedIds.length === 1 ? selectedIds[0] : undefined;
  const element = single ? project.elements[single] : undefined;
  const rel = single ? project.relationships[single] : undefined;
  const counts = countBySeverity(props.diagnostics);
  const shown = useMemo(
    () => (scope === 'all' || selectedIds.length === 0 ? props.diagnostics : props.diagnostics.filter((d) => d.affected.some((id) => selectedIds.includes(id)))),
    [props.diagnostics, scope, selectedIds],
  );
  const tabs: { id: InspectorTab; label: string }[] = [
    { id: 'properties', label: 'Properties' },
    { id: 'relationships', label: 'Relationships' },
    { id: 'validation', label: `Validation${counts.error ? ` · ${counts.error}` : ''}` },
    { id: 'reference', label: 'Reference' },
  ];
  return (
    <aside className="inspector" id="modeler-inspector" aria-label="Inspector">
      <div className="tabs tabs--dense" role="tablist" aria-label="Inspector tabs">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" className="tab" aria-selected={props.tab === t.id} onClick={() => props.onTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="inspector__body">
        {props.tab === 'properties' &&
          (element ? (
            <ElementProperties project={project} element={element} view={view} />
          ) : rel ? (
            <RelationshipProperties project={project} rel={rel} />
          ) : selectedIds.length > 1 ? (
            <p className="hint">{selectedIds.length} items selected. Move them together with the arrow keys, or remove them with Delete.</p>
          ) : (
            <ViewProperties project={project} view={view} />
          ))}
        {props.tab === 'relationships' && <RelationshipsTab project={project} conceptId={element?.id} />}
        {props.tab === 'validation' && (
          <>
            <div className="cluster" style={{ marginBottom: 10 }}>
              <span className="badge badge--error">{counts.error} errors</span>
              <span className="badge badge--warning">{counts.warning} warnings</span>
              <span className="badge badge--recommendation">{counts.recommendation} recommendations</span>
              <span className="badge">{counts.info} info</span>
            </div>
            <div className="cluster" role="group" aria-label="Scope" style={{ marginBottom: 10 }}>
              <button type="button" className="chip" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
                Whole model
              </button>
              <button type="button" className="chip" aria-pressed={scope === 'selection'} onClick={() => setScope('selection')}>
                Selection
              </button>
            </div>
            {counts.error === 0 && (
              <div className="callout callout--success" style={{ marginBottom: 10 }}>
                <CircleCheck aria-hidden="true" />
                <div>No errors. The model can be published.</div>
              </div>
            )}
            <ul className="stack stack--sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {shown.map((d) => (
                <DiagnosticRow key={d.id} d={d} onRepair={props.onRepair} onFocus={(ids) => select(ids.filter((id) => project.elements[id] || project.relationships[id]), 'validation')} />
              ))}
            </ul>
          </>
        )}
        {props.tab === 'reference' && <ReferenceTab project={project} typeId={element?.type ?? rel?.type} />}
      </div>
    </aside>
  );
}
