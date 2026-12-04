import { Monitor, Moon, ScrollText, Sun } from 'lucide-react';
import type { ThemePreference } from '@enterarch/ui';
import type { PublishBundle } from '@enterarch/publisher/read';

/** The EnterArch mark, as in Studio's sidebar (BrandMark) and the favicon. */
export function ProductMark() {
  return (
    <span className="vw-mark" aria-hidden="true">
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <rect x="2" y="2.5" width="11" height="4" rx="1" />
        <rect x="7" y="8" width="11" height="4" rx="1" />
        <rect x="2" y="13.5" width="11" height="4" rx="1" />
      </svg>
    </span>
  );
}

const THEME_OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System theme', Icon: Monitor },
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
];

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}

export function Header(props: {
  bundle: PublishBundle;
  themePreference: ThemePreference;
  onThemeChange: (pref: ThemePreference) => void;
  onOpenNotices: () => void;
}) {
  const { snapshot, publishedAt } = props.bundle;
  return (
    <header className="vw-header">
      <div className="vw-brand">
        <ProductMark />
        <span className="vw-wordmark">
          <span className="vw-wordmark__name">EnterArch</span>
          <span className="vw-wordmark__sub">Offline viewer</span>
        </span>
      </div>
      <div className="vw-title">
        <h1 data-testid="project-title" title={snapshot.projectName}>
          {snapshot.projectName}
        </h1>
        <div className="vw-meta">
          <span className="badge badge--warning" title="Pre-release: provisional inventory and rules, unresolved notation">
            {snapshot.editionName} · provisional
          </span>
          <span className="num" title="Snapshot revision">
            Revision {snapshot.revision}
          </span>
          <code className="vw-hash" title={`Snapshot hash ${snapshot.hash}`} aria-label={`Snapshot hash ${snapshot.hash}`}>
            {snapshot.hash.slice(0, 10)}
          </code>
          <span>
            Published <time dateTime={publishedAt}>{formatDate(publishedAt)}</time>
          </span>
        </div>
      </div>
      <div className="vw-header__actions">
        <button type="button" className="btn btn--sm btn--ghost" aria-label="Notices" title="Third-party notices and file provenance" onClick={props.onOpenNotices}>
          <ScrollText size={16} aria-hidden="true" />
          <span className="vw-hide-narrow">Notices</span>
        </button>
        <div className="vw-segmented" role="group" aria-label="Theme">
          {THEME_OPTIONS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              className="btn btn--sm btn--icon btn--ghost"
              aria-pressed={props.themePreference === value}
              aria-label={label}
              title={label}
              onClick={() => props.onThemeChange(value)}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
