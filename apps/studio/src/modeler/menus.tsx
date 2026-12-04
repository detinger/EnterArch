import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react';
import {
  deleteImpact,
  elementType,
  getEdition,
  relationshipType,
  typeLabel,
  type EditionId,
  type Project,
  type RelationshipType,
} from '@enterarch/archimate-core';
import { RELATIONSHIP_ORDER, allowedRelationships, checkRelationship, suggestions } from '@enterarch/archimate-rules';
import { TypePreview } from '@enterarch/archimate-renderer';
import { Dialog, PopoverMenu } from '../components/Overlay.tsx';
import { useNotationTheme } from '../lib/util.ts';

function StatusChip({ basis }: { basis?: string }) {
  if (basis !== 'derived-eligible') return null;
  return (
    <span className="badge" title="Eligible as a derived relationship over a chain of direct ones">
      derived
    </span>
  );
}

/** Relationship choice for an exact endpoint pair (drop on an existing element). */
export function ConnectMenu(props: {
  x: number;
  y: number;
  edition: EditionId;
  sourceType: string;
  targetType: string;
  sourceName: string;
  targetName: string;
  guided: boolean;
  onPick: (rel: RelationshipType) => void;
  onClose: () => void;
}) {
  const { edition, sourceType, targetType } = props;
  const [showExcluded, setShowExcluded] = useState(false);
  const allowed = allowedRelationships(edition, sourceType, targetType);
  const excluded = RELATIONSHIP_ORDER.filter((r) => !allowed.includes(r));
  return (
    <PopoverMenu x={props.x} y={props.y} onClose={props.onClose} label="Choose a relationship" width={340}>
      <div className="menu__group">
        {props.sourceName} → {props.targetName}
      </div>
      {allowed.map((r) => {
        const check = checkRelationship(edition, sourceType, r, targetType);
        const def = relationshipType(edition, r)!;
        return (
          <button key={r} type="button" className="menu__item menu__item--stack" onClick={() => props.onPick(r)}>
            <span className="cluster" style={{ gap: 6 }}>
              <strong>{def.name}</strong>
              <StatusChip basis={check.basis} />
              {check.status === 'unresolved' && <span className="badge badge--warning">unresolved</span>}
            </span>
            {props.guided && <span className="hint">{def.reading.replace('{source}', props.sourceName).replace('{target}', props.targetName)}</span>}
          </button>
        );
      })}
      <div className="menu__sep" />
      <button type="button" className="menu__item" onClick={() => setShowExcluded((v) => !v)} aria-expanded={showExcluded}>
        {showExcluded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Why not others? ({excluded.length})
      </button>
      {showExcluded && (
        <ul className="menu__explain">
          {excluded.map((r) => (
            <li key={r}>
              <strong>{typeLabel(edition, r)}:</strong> {checkRelationship(edition, sourceType, r, targetType).reason}
            </li>
          ))}
        </ul>
      )}
    </PopoverMenu>
  );
}

/** Construct + relationship combinations for a drop on empty space or “Add”. */
export function AddRelatedMenu(props: {
  x: number;
  y: number;
  edition: EditionId;
  anchorType: string;
  anchorName: string;
  direction: 'from' | 'to';
  guided: boolean;
  onPick: (rel: RelationshipType, typeId: string, direction: 'from' | 'to') => void;
  onClose: () => void;
}) {
  const theme = useNotationTheme();
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState(props.direction);
  const all = useMemo(() => suggestions(props.edition, props.anchorType, direction, 400), [props.edition, props.anchorType, direction]);
  const q = query.trim().toLowerCase();
  const list = q
    ? all.filter((s) => `${typeLabel(props.edition, s.typeId)} ${typeLabel(props.edition, s.relationship)} ${elementType(props.edition, s.typeId)?.aliases.join(' ')}`.toLowerCase().includes(q))
    : all.slice(0, 14);
  return (
    <PopoverMenu x={props.x} y={props.y} onClose={props.onClose} label="Add a related element" width={360}>
      <div className="menu__toolbar">
        <input className="input input--sm" placeholder="Filter element or relationship…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter candidates" />
        <div className="cluster" role="group" aria-label="Direction" style={{ gap: 4 }}>
          <button type="button" className="btn btn--sm" aria-pressed={direction === 'from'} onClick={() => setDirection('from')}>
            From {props.anchorName ? 'it' : ''}
          </button>
          <button type="button" className="btn btn--sm" aria-pressed={direction === 'to'} onClick={() => setDirection('to')}>
            Into it
          </button>
        </div>
      </div>
      {props.guided && <div className="menu__group">Ranked by relevance; only combinations the rules permit are listed.</div>}
      {list.length === 0 && <div className="menu__empty">No permitted combination matches.</div>}
      {list.map((s) => (
        <button key={`${s.relationship}-${s.typeId}`} type="button" className="menu__item" onClick={() => props.onPick(s.relationship, s.typeId, direction)}>
          <TypePreview typeId={s.typeId} theme={theme} size={30} />
          <span className="row__label">
            {direction === 'from' ? (
              <>
                <span className="subtle">{typeLabel(props.edition, s.relationship)} →</span> {typeLabel(props.edition, s.typeId)}
              </>
            ) : (
              <>
                {typeLabel(props.edition, s.typeId)} <span className="subtle">→ {typeLabel(props.edition, s.relationship)}</span>
              </>
            )}
          </span>
          <StatusChip basis={s.basis} />
        </button>
      ))}
      {!q && all.length > 14 && <div className="menu__empty">{all.length - 14} more — type to filter.</div>}
    </PopoverMenu>
  );
}

/** Keyboard connection flow: source → direction → compatible endpoint → relationship. */
export function ConnectDialog(props: {
  project: Project;
  anchorId: string;
  direction: 'from' | 'to';
  candidateIds: string[];
  onCommit: (sourceId: string, rel: RelationshipType, targetId: string) => void;
  onClose: () => void;
}) {
  const { project } = props;
  const edition = project.edition;
  const anchor = project.elements[props.anchorId];
  const [direction, setDirection] = useState(props.direction);
  const [other, setOther] = useState('');
  const [rel, setRel] = useState<RelationshipType | ''>('');
  const pairs = props.candidateIds
    .filter((id) => id !== anchor.id)
    .map((id) => {
      const e = project.elements[id];
      const s = direction === 'from' ? anchor.type : e.type;
      const t = direction === 'from' ? e.type : anchor.type;
      return { id, e, rels: allowedRelationships(edition, s, t) };
    })
    .sort((a, b) => Number(b.rels.length > 1) - Number(a.rels.length > 1) || a.e.name.localeCompare(b.e.name));
  const chosen = pairs.find((p) => p.id === other);
  const name = (id: string) => project.elements[id]?.name || typeLabel(edition, project.elements[id]?.type ?? '');
  return (
    <Dialog
      title={direction === 'from' ? `Connect from “${name(anchor.id)}”` : `Connect to “${name(anchor.id)}”`}
      onClose={props.onClose}
      size="sm"
      footer={
        <>
          <button type="button" className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!chosen || !rel}
            onClick={() => rel && chosen && (direction === 'from' ? props.onCommit(anchor.id, rel, chosen.id) : props.onCommit(chosen.id, rel, anchor.id))}
          >
            Connect
          </button>
        </>
      }
    >
      <div className="field">
        <span className="field__label">Direction</span>
        <div className="cluster">
          <button type="button" className="btn btn--sm" aria-pressed={direction === 'from'} onClick={() => setDirection('from')}>
            {name(anchor.id)} → other
          </button>
          <button type="button" className="btn btn--sm" aria-pressed={direction === 'to'} onClick={() => setDirection('to')}>
            other → {name(anchor.id)}
          </button>
        </div>
      </div>
      <div className="field">
        <label htmlFor="cd-other">{direction === 'from' ? 'Target' : 'Source'} element in this view</label>
        <select id="cd-other" className="select" value={other} onChange={(e) => (setOther(e.target.value), setRel(''))}>
          <option value="">Choose…</option>
          {pairs.map((p) => (
            <option key={p.id} value={p.id} disabled={p.rels.length === 0}>
              {name(p.id)} ({typeLabel(edition, p.e.type)}){p.rels.filter((r) => r !== 'association').length === 0 ? ' — association only' : ''}
            </option>
          ))}
        </select>
        <span className="hint">Elements are listed with the relationships the rules permit in this direction.</span>
      </div>
      {chosen && (
        <div className="field">
          <label htmlFor="cd-rel">Relationship</label>
          <select id="cd-rel" className="select" value={rel} onChange={(e) => setRel(e.target.value as RelationshipType)}>
            <option value="">Choose…</option>
            {chosen.rels.map((r) => {
              const c = direction === 'from' ? checkRelationship(edition, anchor.type, r, chosen.e.type) : checkRelationship(edition, chosen.e.type, r, anchor.type);
              return (
                <option key={r} value={r}>
                  {typeLabel(edition, r)}
                  {c.basis === 'derived-eligible' ? ' (derived)' : ''}
                </option>
              );
            })}
          </select>
          {rel && (
            <span className="hint">
              {(direction === 'from' ? checkRelationship(edition, anchor.type, rel, chosen.e.type) : checkRelationship(edition, chosen.e.type, rel, anchor.type)).reason}
            </span>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Impact preview before global deletion (PLAN.md 2.1). */
export function DeleteFromModelDialog({ project, conceptIds, onConfirm, onClose }: { project: Project; conceptIds: string[]; onConfirm: () => void; onClose: () => void }) {
  const impact = deleteImpact(project, conceptIds);
  const edition = getEdition(project.edition);
  const name = (id: string) => {
    const e = project.elements[id];
    if (e) return `${e.name || '(unnamed)'} — ${typeLabel(edition.id, e.type)}`;
    const r = project.relationships[id];
    if (r) return `${typeLabel(edition.id, r.type)}: ${project.elements[r.source]?.name ?? r.source} → ${project.elements[r.target]?.name ?? r.target}`;
    return id;
  };
  return (
    <Dialog
      title="Delete from model"
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} data-autofocus>
            Cancel
          </button>
          <button type="button" className="btn btn--danger" onClick={onConfirm}>
            Delete {impact.elementIds.length + impact.relationshipIds.length} concept(s)
          </button>
        </>
      }
    >
      <div className="callout callout--warning" style={{ marginBottom: 12 }}>
        <TriangleAlert aria-hidden="true" />
        <div>This removes the concepts from the model and from every view. It can be undone. To hide them from this view only, use “Remove from view”.</div>
      </div>
      <h4>Elements ({impact.elementIds.length})</h4>
      <ul className="compact-list">{impact.elementIds.map((id) => <li key={id}>{name(id)}</li>)}</ul>
      <h4>Relationships ({impact.relationshipIds.length}, including cascades)</h4>
      <ul className="compact-list">{impact.relationshipIds.map((id) => <li key={id}>{name(id)}</li>)}</ul>
      <h4>Affected views ({impact.views.length})</h4>
      <ul className="compact-list">
        {impact.views.map((v) => (
          <li key={v.viewId}>
            {v.viewName}: {v.nodeCount} element occurrence(s), {v.connectionCount} connection(s)
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
