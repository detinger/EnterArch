import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Activity, Grid3x3, Network, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Table2 } from 'lucide-react';
import { NOTATION_THEMES } from '@enterarch/archimate-notation';
import { applyTheme, type ThemePreference } from '@enterarch/ui';
import type { LicenseNotice, PublishBundle } from '@enterarch/publisher/read';
import { readRunRecords } from '@enterarch/simulation/replay';
import { Canvas, type Filters, type FocusRequest } from './components/Canvas.tsx';
import { DetailsPanel } from './components/DetailsPanel.tsx';
import { Header, ProductMark } from './components/Header.tsx';
import { IndexPanel } from './components/IndexPanel.tsx';
import { MatrixPanel } from './components/MatrixPanel.tsx';
import { RelationshipMatrixPanel } from './components/RelationshipMatrixPanel.tsx';
import { NoticesDialog } from './components/NoticesDialog.tsx';
import { PrereleaseNotice } from './components/PrereleaseNotice.tsx';
import { RunsPanel } from './components/RunsPanel.tsx';
import { buildIndex } from './model-index.ts';
import { saveThemePreference } from './storage.ts';

type Tab = 'diagram' | 'matrix' | 'relationships' | 'runs';
const BASE_TABS: { id: Tab; label: string; Icon: typeof Network }[] = [
  { id: 'diagram', label: 'Diagram', Icon: Network },
  { id: 'matrix', label: 'Domain × aspect', Icon: Grid3x3 },
  { id: 'relationships', label: 'Relationships', Icon: Table2 },
];
const RUNS_TAB = { id: 'runs' as const, label: 'Runs', Icon: Activity };

function useTheme(initial: ThemePreference) {
  const [preference, setPreference] = useState<ThemePreference>(initial);
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => applyTheme(initial));
  useEffect(() => {
    setResolved(applyTheme(preference));
    if (preference !== 'system' || typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setResolved(applyTheme('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [preference]);
  const change = useCallback((pref: ThemePreference) => {
    setPreference(pref);
    saveThemePreference(pref);
  }, []);
  return { preference, resolved, change };
}

export function App({ bundle, notices, initialTheme }: { bundle: PublishBundle; notices: LicenseNotice[]; initialTheme: ThemePreference }) {
  const project = bundle.project;
  const index = useMemo(() => buildIndex(project), [project]);
  // Run records are opt-in content (PLAN.md 2.9); the Runs tab exists only when the file has some.
  const runRecords = useMemo(() => readRunRecords(bundle.runs), [bundle.runs]);
  const TABS = bundle.runs.length > 0 ? [...BASE_TABS, RUNS_TAB] : BASE_TABS;
  const theme = useTheme(initialTheme);
  const notation = NOTATION_THEMES[theme.resolved];

  const firstView = project.views.find((v) => v.id === project.workspace.lastViewId) ?? project.views[0];
  const [activeViewId, setActiveViewId] = useState<string | undefined>(firstView?.id);
  const activeView = project.views.find((v) => v.id === activeViewId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('diagram');
  const [filters, setFilters] = useState<Filters>({ domains: [], relationshipTypes: [] });
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ diagram: null, matrix: null, relationships: null, runs: null });

  useEffect(() => {
    document.title = bundle.snapshot.projectName;
  }, [bundle.snapshot.projectName]);

  /** Select a concept and show it on the diagram, switching to a view that contains it if needed. */
  const reveal = useCallback(
    (conceptId: string) => {
      setSelectedId(conceptId);
      const views = index.viewsByConcept.get(conceptId) ?? [];
      if (views.length === 0) return;
      const target = activeViewId && views.includes(activeViewId) ? activeViewId : views[0];
      setActiveViewId(target);
      // Stay in the Runs tab while replaying: it shows the same views with the replay marks.
      setTab((current) => (current === 'runs' ? current : 'diagram'));
      setFocusRequest((prev) => ({ conceptId, nonce: (prev?.nonce ?? 0) + 1 }));
    },
    [index, activeViewId],
  );
  const openView = useCallback((viewId: string, conceptId?: string) => {
    setActiveViewId(viewId);
    setTab((current) => (current === 'runs' ? current : 'diagram'));
    if (conceptId) setFocusRequest((prev) => ({ conceptId, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  // "/" focuses search from anywhere except text fields.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    setTab(TABS[next].id);
    tabRefs.current[TABS[next].id]?.focus();
  };

  return (
    <div className="vw-app">
      <a className="vw-skip" href="#vw-main">
        Skip to diagram
      </a>
      <Header bundle={bundle} themePreference={theme.preference} onThemeChange={theme.change} onOpenNotices={() => setNoticesOpen(true)} />
      <PrereleaseNotice prerelease={bundle.prerelease} />
      <div className={`vw-body${leftOpen ? '' : ' is-left-collapsed'}${rightOpen ? '' : ' is-right-collapsed'}`}>
        <IndexPanel
          project={project}
          index={index}
          activeViewId={activeViewId}
          selectedId={selectedId}
          searchRef={searchRef}
          onSelectView={(id) => openView(id)}
          onPick={reveal}
        />
        <main id="vw-main" className="vw-main" tabIndex={-1}>
          <div className="vw-toolbar">
            <button
              type="button"
              className="vw-pane-toggle"
              aria-label={leftOpen ? 'Hide the index panel' : 'Show the index panel'}
              aria-expanded={leftOpen}
              title={leftOpen ? 'Hide index' : 'Show index'}
              onClick={() => setLeftOpen((o) => !o)}
            >
              {leftOpen ? <PanelLeftClose size={16} aria-hidden="true" /> : <PanelLeftOpen size={16} aria-hidden="true" />}
            </button>
            <div className="tabs vw-tabs" role="tablist" aria-label="Exploration">
              {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                id={`vw-tab-${id}`}
                className="tab"
                aria-selected={tab === id}
                aria-controls={tab === id ? `vw-panel-${id}` : undefined}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={onTabKey}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
              </button>
            ))}
            </div>
            <button
              type="button"
              className="vw-pane-toggle vw-pane-toggle--right"
              aria-label={rightOpen ? 'Hide the details panel' : 'Show the details panel'}
              aria-expanded={rightOpen}
              title={rightOpen ? 'Hide details' : 'Show details'}
              onClick={() => setRightOpen((o) => !o)}
            >
              {rightOpen ? <PanelRightClose size={16} aria-hidden="true" /> : <PanelRightOpen size={16} aria-hidden="true" />}
            </button>
          </div>
          <div id={`vw-panel-${tab}`} role="tabpanel" aria-labelledby={`vw-tab-${tab}`} className="vw-panel">
            {tab === 'diagram' ? (
              activeView ? (
                <Canvas
                  project={project}
                  view={activeView}
                  theme={notation}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  filters={filters}
                  onFiltersChange={setFilters}
                  focusRequest={focusRequest}
                />
              ) : (
                <div className="empty">
                  <h3>No views</h3>
                  <p>This publication contains no views. Use search or the Domain × aspect table to explore its elements.</p>
                </div>
              )
            ) : tab === 'matrix' ? (
              <MatrixPanel project={project} theme={notation} selectedId={selectedId} onSelectElement={setSelectedId} />
            ) : tab === 'relationships' ? (
              <RelationshipMatrixPanel project={project} selectedId={selectedId} onSelectElement={setSelectedId} />
            ) : (
              <RunsPanel
                bundle={bundle}
                runs={runRecords.runs}
                unreadable={runRecords.unreadable}
                project={project}
                index={index}
                viewId={activeViewId}
                onViewChange={setActiveViewId}
                theme={notation}
                selectedId={selectedId}
                onSelect={setSelectedId}
                filters={filters}
                onFiltersChange={setFilters}
                focusRequest={focusRequest}
              />
            )}
          </div>
        </main>
        <DetailsPanel bundle={bundle} index={index} selectedId={selectedId} view={activeView} theme={notation} onNavigate={reveal} onOpenView={openView} />
      </div>
      <NoticesDialog open={noticesOpen} onClose={() => setNoticesOpen(false)} notices={notices} bundle={bundle} />
    </div>
  );
}

/** Shown when the embedded bundle cannot be read. All text is rendered as text. */
export function LoadError({ message }: { message: string }) {
  return (
    <div className="vw-error">
      <div className="card vw-error__card" role="alert">
        <div className="vw-brand">
          <ProductMark />
          <span className="vw-wordmark">
            <span className="vw-wordmark__name">EnterArch</span>
            <span className="vw-wordmark__sub">Offline viewer</span>
          </span>
        </div>
        <h1 className="vw-error__title">This model cannot be opened</h1>
        <div className="callout callout--error">
          <p>{message}</p>
        </div>
        <p className="hint">Publish the model again from EnterArch, or ask the sender for a new copy of the file.</p>
      </div>
    </div>
  );
}
