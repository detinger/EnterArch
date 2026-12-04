import { memo, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { JUNCTION_TYPE, getEdition, legacy32NamesFor, typeLabel, type Element, type Project, type View } from '@enterarch/archimate-core';
import { searchPalette } from '@enterarch/archimate-rules';
import type { NotationTheme } from '@enterarch/archimate-notation';
import { TypePreview } from '@enterarch/archimate-renderer';
import { useNotationTheme } from '../lib/util.ts';

export const DND_TYPE = 'application/x-enterarch-type';
export const DND_CONCEPT = 'application/x-enterarch-concept';

/** Memoized: the Modeler re-renders while nodes are dragged, and the Model tab can list thousands of rows. */
export const Palette = memo(function Palette(props: {
  project: Project;
  view: View;
  guided: boolean;
  onAddType: (typeId: string, junctionType?: 'and' | 'or') => void;
  onAddExisting: (conceptId: string) => void;
  onSelectConcept: (conceptId: string) => void;
  selectedIds: string[];
}) {
  const { project } = props;
  const theme = useNotationTheme();
  const edition = getEdition(project.edition);
  const [tab, setTab] = useState<'constructs' | 'model'>('constructs');
  const [query, setQuery] = useState('');
  const hits = useMemo(() => searchPalette(project.edition, query), [project.edition, query]);
  const grouped = useMemo(() => {
    if (query.trim()) return [{ id: 'results', name: `${hits.length} match${hits.length === 1 ? '' : 'es'}`, items: hits.map((h) => h.type) }];
    return edition.domains.map((d) => ({ id: d.id, name: d.name, items: hits.filter((h) => h.type.domain === d.id).map((h) => h.type) }));
  }, [edition, hits, query]);
  const inView = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of props.view.nodes) m.set(n.conceptId, (m.get(n.conceptId) ?? 0) + 1);
    return m;
  }, [props.view]);
  const elements = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(project.elements)
      .filter((e) => e.type !== JUNCTION_TYPE)
      .filter((e) => !q || `${e.name} ${e.id} ${typeLabel(project.edition, e.type)}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }, [project, query]);

  return (
    <aside className="palette" aria-label="Construct palette">
      <div className="tabs tabs--dense" role="tablist">
        <button type="button" role="tab" className="tab" aria-selected={tab === 'constructs'} onClick={() => setTab('constructs')}>
          Constructs
        </button>
        <button type="button" role="tab" className="tab" aria-selected={tab === 'model'} onClick={() => setTab('model')}>
          Model ({elements.length})
        </button>
      </div>
      <div className="palette__search">
        <input
          className="input input--sm"
          type="search"
          placeholder={tab === 'constructs' ? 'Search name, alias, meaning…' : 'Search elements or ID…'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={tab === 'constructs' ? 'Search constructs' : 'Search model elements'}
        />
      </div>
      <div className="palette__body">
        {tab === 'constructs' ? (
          <>
            {props.guided && !query && <p className="hint palette__hint">Drag a construct onto the canvas, or press Enter to add it at the centre.</p>}
            {grouped.map((g) =>
              g.items.length === 0 ? null : (
                <section key={g.id} className="palette__group" aria-label={g.name}>
                  <h4 className="palette__group-label">{g.name}</h4>
                  <ul className="palette__grid">
                    {g.items.map((t) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          className="palette__item"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData(DND_TYPE, t.id);
                            e.dataTransfer.effectAllowed = 'copy';
                          }}
                          onClick={() => props.onAddType(t.id)}
                          title={`${t.name} — ${t.meaning}\nIn Archi (ArchiMate 3.2): ${legacy32NamesFor(t.id)}`}
                        >
                          <TypePreview typeId={t.id} theme={theme} size={34} />
                          <span className="palette__name">{t.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ),
            )}
            {!query && (
              <section className="palette__group" aria-label="Connectors">
                <h4 className="palette__group-label">Connectors</h4>
                <ul className="palette__grid">
                  {(['and', 'or'] as const).map((j) => (
                    <li key={j}>
                      <button type="button" className="palette__item" onClick={() => props.onAddType(JUNCTION_TYPE, j)} title={`${j === 'and' ? 'And' : 'Or'} junction (unresolved for C260)`}>
                        <svg width="34" height="22" aria-hidden="true">
                          <circle cx="17" cy="11" r="6" fill={j === 'and' ? theme.fills.junction : theme.surface} stroke={theme.line} />
                        </svg>
                        <span className="palette__name">{j === 'and' ? 'And junction' : 'Or junction'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : (
          <ul className="row-list" aria-label="Model elements">
            {elements.map((e) => (
              <ModelRow
                key={e.id}
                element={e}
                count={inView.get(e.id) ?? 0}
                selected={props.selectedIds.includes(e.id)}
                theme={theme}
                onSelect={props.onSelectConcept}
                onAdd={props.onAddExisting}
              />
            ))}
            {elements.length === 0 && <li className="hint" style={{ padding: 8 }}>No elements yet.</li>}
          </ul>
        )}
      </div>
    </aside>
  );
});

/** One row of the Model tab; memoized so a selection change re-renders only the rows it affects. */
const ModelRow = memo(function ModelRow({
  element: e,
  count,
  selected,
  theme,
  onSelect,
  onAdd,
}: {
  element: Element;
  count: number;
  selected: boolean;
  theme: NotationTheme;
  onSelect: (conceptId: string) => void;
  onAdd: (conceptId: string) => void;
}) {
  return (
    <li>
      <div
        className={`row row--interactive${selected ? ' row--selected' : ''}`}
        draggable
        onDragStart={(ev) => {
          ev.dataTransfer.setData(DND_CONCEPT, e.id);
          ev.dataTransfer.effectAllowed = 'copy';
        }}
        role="button"
        tabIndex={0}
        onClick={() => onSelect(e.id)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') onSelect(e.id);
        }}
        aria-pressed={selected}
      >
        <TypePreview typeId={e.type} theme={theme} size={26} />
        <span className="row__label" title={`${e.name} (${e.id})`}>
          {e.name || <em className="subtle">unnamed</em>}
        </span>
        {count > 0 ? (
          <span className="row__meta" title="Occurrences in this view">
            in view{count > 1 ? ` ×${count}` : ''}
          </span>
        ) : (
          <button type="button" className="btn btn--ghost btn--icon btn--sm" onClick={(ev) => (ev.stopPropagation(), onAdd(e.id))} title="Add to this view (reuse)" aria-label={`Add ${e.name} to this view`}>
            <Plus size={14} />
          </button>
        )}
      </div>
    </li>
  );
});
