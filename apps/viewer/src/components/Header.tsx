import { Monitor, Moon, ScrollText, Sun } from 'lucide-react';
import type { ThemePreference } from '@hexarch/ui';
import type { PublishBundle } from '@hexarch/publisher/read';

/** The HEXarch mark, as in Studio's sidebar (BrandMark) and the favicon. */
export function ProductMark() {
  return (
    <span className="vw-mark" aria-hidden="true">
      <svg viewBox="0 0 100 100" width="30" height="30" focusable="false">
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
export function Wordmark() {
  return (
    <span className="vw-wordmark__name">
      <span className="vw-wordmark__hex">HEX</span>arch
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
          <Wordmark />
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
