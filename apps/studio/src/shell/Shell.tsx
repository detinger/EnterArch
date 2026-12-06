import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BookMarked,
  BookOpen,
  CircleAlert,
  FileOutput,
  FolderOpen,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Monitor,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Shapes,
  ShieldAlert,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { useStudio } from '../state/store.ts';
import { ProjectIdentity, SaveStatus } from './ProjectStatus.tsx';

const NAV: { group?: string; items: { to: string; label: string; icon: typeof Shapes; needsProject?: boolean }[] }[] = [
  {
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard },
      { to: '/projects', label: 'Projects', icon: FolderOpen },
    ],
  },
  {
    group: 'Workspace',
    items: [
      { to: '/modeler', label: 'Modeler', icon: Shapes, needsProject: true },
      { to: '/views', label: 'Views', icon: LayoutGrid, needsProject: true },
      { to: '/analyze', label: 'Analyze', icon: Network, needsProject: true },
      { to: '/publish', label: 'Publish', icon: FileOutput, needsProject: true },
    ],
  },
  {
    group: 'Learn',
    items: [
      { to: '/learn', label: 'Lessons', icon: BookOpen },
      { to: '/examples', label: 'Examples', icon: Library },
      { to: '/challenges', label: 'Challenges', icon: Trophy },
      { to: '/reference', label: 'Reference', icon: BookMarked },
    ],
  },
];

export function BrandMark({ size = 30 }: { size?: number }) {
  // HEXarch mark: two nested hexagon outlines around a solid core (same geometry as public/icon.svg).
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 100 100" focusable="false">
        <g fill="none" stroke="currentColor">
          <polygon points="50,6.2 87.9,28.1 87.9,71.9 50,93.8 12.1,71.9 12.1,28.1" strokeWidth="7.4" />
          <polygon points="50,24.6 72,37.3 72,62.7 50,75.4 28,62.7 28,37.3" strokeWidth="6" />
        </g>
        <polygon points="50,36.4 61.8,43.2 61.8,56.8 50,63.6 38.2,56.8 38.2,43.2" fill="currentColor" />
      </svg>
    </span>
  );
}

/** “HEXarch” with “HEX” in the brand colour, as in the logo. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={className}>
      <span className="wordmark-hex">HEX</span>arch
    </span>
  );
}

function ThemeSwitch({ compact }: { compact: boolean }) {
  const pref = useStudio((s) => s.themePref);
  const setPref = useStudio((s) => s.setThemePref);
  const next = pref === 'system' ? 'light' : pref === 'light' ? 'dark' : 'system';
  const Icon = pref === 'system' ? Monitor : pref === 'light' ? Sun : Moon;
  return (
    <button type="button" className="sidebar__link sidebar__utility" onClick={() => setPref(next)} title={`Theme: ${pref}. Switch to ${next}.`}>
      <Icon size={18} aria-hidden="true" />
      <span className={compact ? 'visually-hidden' : undefined}>Theme: {pref}</span>
    </button>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('hexarch.sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('hexarch.sidebar', collapsed ? 'collapsed' : 'expanded');
    } catch {
      /* ignore */
    }
  }, [collapsed]);
  const project = useStudio((s) => s.history?.present ?? null);
  const saveState = useStudio((s) => s.saveState);
  const saveMessage = useStudio((s) => s.saveMessage);
  const recovered = useStudio((s) => s.recoveredNotice);
  const repoError = useStudio((s) => s.repoError);
  const reload = useStudio((s) => s.reloadFromStorage);
  const saveCopy = useStudio((s) => s.saveAsCopy);
  const location = useLocation();
  const bleed = location.pathname.startsWith('/modeler');

  return (
    <div className="shell" data-sidebar={collapsed ? 'collapsed' : 'expanded'}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <nav className="sidebar" aria-label="Primary">
        <div className="sidebar__brand">
          <BrandMark />
          {!collapsed && (
            <div className="sidebar__wordmark">
              <span className="sidebar__name-row">
                <Wordmark className="sidebar__name" />
                <span className="sidebar__stage" title="Pre-release: provisional ArchiMate 4 inventory and rules, unresolved notation">
                  pre-release
                </span>
              </span>
              <span className="sidebar__subtitle">Enterprise Architecture Studio</span>
            </div>
          )}
        </div>
        <div className="sidebar__nav">
          {NAV.map((g, gi) => (
            <div key={gi} className="sidebar__group">
              {g.group && <div className={collapsed ? 'visually-hidden' : 'sidebar__group-label'}>{g.group}</div>}
              {g.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) => `sidebar__link${isActive ? ' is-active' : ''}${item.needsProject && !project ? ' is-dim' : ''}`}
                  title={collapsed ? item.label : undefined}
                >
                  <item.icon size={18} aria-hidden="true" />
                  <span className={collapsed ? 'visually-hidden' : undefined}>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </div>
        <div className="sidebar__footer">
          <ThemeSwitch compact={collapsed} />
          <button type="button" className="sidebar__link sidebar__utility" onClick={() => setCollapsed((c) => !c)} aria-expanded={!collapsed}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
            <span className={collapsed ? 'visually-hidden' : undefined}>{collapsed ? 'Expand navigation' : 'Collapse navigation'}</span>
          </button>
        </div>
      </nav>
      <div className="shell__column">
        {/* In the Modeler the project name, edition, revision and save state sit in its toolbar ribbon. */}
        {!(bleed && project) && (
        <header className="shell__header">
          {project ? (
            <>
              <ProjectIdentity project={project} />
              <span className="shell__spacer" />
              <SaveStatus />
            </>
          ) : (
            <>
              <span className="shell__title">No project open</span>
              <span className="shell__spacer" />
            </>
          )}
        </header>
        )}
        {repoError && (
          <div className="shell__banner shell__banner--error" role="alert">
            <CircleAlert size={16} aria-hidden="true" /> Local storage is unavailable ({repoError}). Projects cannot be saved in this browser session.
          </div>
        )}
        {(saveState === 'conflict' || saveState === 'error') && (
          <div className="shell__banner shell__banner--error" role="alert">
            <ShieldAlert size={16} aria-hidden="true" />
            <span className="shell__banner-text">{saveMessage}</span>
            {saveState === 'conflict' && (
              <>
                <button type="button" className="btn btn--sm" onClick={() => void reload()}>
                  Reload stored version
                </button>
                <button type="button" className="btn btn--sm btn--primary" onClick={() => void saveCopy()}>
                  Save my version as a copy
                </button>
              </>
            )}
          </div>
        )}
        {recovered && <RecoveredBanner text={recovered} />}
        <main id="main" tabIndex={-1} className={`shell__main${bleed ? ' shell__main--bleed' : ''}`}>
          {children}
        </main>
      </div>
      <Toasts />
    </div>
  );
}

function RecoveredBanner({ text }: { text: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="shell__banner shell__banner--warning" role="status">
      <CircleAlert size={16} aria-hidden="true" />
      <span className="shell__banner-text">{text}</span>
      <button type="button" className="btn btn--sm btn--ghost btn--icon" onClick={() => setOpen(false)} aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  );
}

function Toasts() {
  const toasts = useStudio((s) => s.toasts);
  const dismiss = useStudio((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast--${t.kind}`}>
          <div className="cluster" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <span>{t.message}</span>
            <span className="cluster" style={{ flexWrap: 'nowrap' }}>
              {t.action && (
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => {
                    t.action!.run();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" className="btn btn--sm btn--ghost btn--icon" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
                <X size={14} />
              </button>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Pre-release scope statement (PLAN.md 4.4 item 5). */
/** Purpose, testing status, license and trademark attribution, shown on the Overview page. */
export function AboutNotice() {
  return (
    <footer className="hint" style={{ marginTop: 32 }}>
      HEXarch is a non-profit project made solely for educational purposes. It has not been tested against the licensed ArchiMate® specification or
      certified by The Open Group, and it is not intended for production use. Released under the MIT License. ArchiMate® is a registered trademark of
      The Open Group; HEXarch is not affiliated with or endorsed by The Open Group.
    </footer>
  );
}

export function PrereleaseNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className="callout callout--warning">
      <ShieldAlert aria-hidden="true" />
      <div>
        <strong>Pre-release — incomplete scope.</strong>{' '}
        {compact ? (
          <>ArchiMate 4 inventory and rules are provisional and the notation is unresolved. Not reviewed against C260; not for public release.</>
        ) : (
          <>
            The ArchiMate 4 element inventory is derived from the publisher’s public change list, the relationship rules are HEXarch-authored
            provisional patterns (not the C260 Appendix B tables), and every symbol is an unresolved placeholder. Nothing here has been reviewed
            against the licensed C260 text, and this build makes no conformance claim. See Reference → Coverage for the full status.
          </>
        )}
      </div>
    </div>
  );
}
