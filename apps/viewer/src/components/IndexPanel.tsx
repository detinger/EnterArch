import { useMemo, useState, type RefObject } from 'react';
import { Layers, Search } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import { searchConcepts, type ModelIndex } from '../model-index.ts';

export function IndexPanel(props: {
  project: Project;
  index: ModelIndex;
  activeViewId: string | undefined;
  selectedId: string | null;
  searchRef: RefObject<HTMLInputElement | null>;
  onSelectView: (viewId: string) => void;
  onPick: (conceptId: string) => void;
}) {
  const { project, index, searchRef } = props;
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchConcepts(index, query), [index, query]);
  const searching = query.trim().length > 0;

  return (
    <nav className="vw-index" aria-label="Model index">
      <div className="vw-index__search" role="search">
        <label className="vw-label" htmlFor="vw-search">
          Search
        </label>
        <div className="vw-search">
          <Search size={14} aria-hidden="true" className="vw-search__icon" />
          <input
            ref={searchRef}
            id="vw-search"
            className="input input--sm vw-search__input"
            type="search"
            placeholder="Name, type or ID"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.hits[0]) {
                e.preventDefault();
                props.onPick(results.hits[0].id);
              } else if (e.key === 'Escape' && query) {
                e.preventDefault();
                setQuery('');
              }
            }}
            aria-describedby="vw-search-status"
          />
        </div>
        <p id="vw-search-status" className="hint vw-search__status" aria-live="polite">
          {searching ? (results.total === 0 ? 'No matches.' : results.total > results.hits.length ? `Showing ${results.hits.length} of ${results.total} matches.` : `${results.total} ${results.total === 1 ? 'match' : 'matches'}.`) : ''}
        </p>
        {searching && results.hits.length > 0 && (
          <ul className="row-list vw-results" aria-label="Search results">
            {results.hits.map((hit) => {
              const views = index.viewsByConcept.get(hit.id)?.length ?? 0;
              return (
                <li key={hit.id}>
                  <button
                    type="button"
                    className={`row row--interactive vw-result${props.selectedId === hit.id ? ' row--selected' : ''}`}
                    onClick={() => props.onPick(hit.id)}
                    data-concept-id={hit.id}
                  >
                    <span className="vw-result__main">
                      <span className="vw-result__name">{hit.name}</span>
                      <span className="vw-result__meta">
                        {hit.typeLabel} · <span className="mono">{hit.id}</span>
                        {views === 0 ? ' · in no view' : ''}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="vw-index__views">
        <h2 className="vw-group-label">
          <Layers size={13} aria-hidden="true" /> Views <span className="num">({project.views.length})</span>
        </h2>
        {project.views.length === 0 ? (
          <p className="hint">This publication contains no views.</p>
        ) : (
          <ul className="row-list">
            {project.views.map((v) => {
              const active = v.id === props.activeViewId;
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    className={`row row--interactive${active ? ' row--selected' : ''}`}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => props.onSelectView(v.id)}
                  >
                    <span className="row__label">{v.name || 'Untitled view'}</span>
                    <span className="row__meta num">{v.nodes.length}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </nav>
  );
}
