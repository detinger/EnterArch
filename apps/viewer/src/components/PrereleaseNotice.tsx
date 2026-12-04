import { useId, useState } from 'react';
import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react';
import type { PublishBundle } from '@enterarch/publisher/read';

/** Always-visible statement of pre-release scope (PLAN.md 4.4 item 5). */
export function PrereleaseNotice({ prerelease }: { prerelease: PublishBundle['prerelease'] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <section className="vw-prerelease callout callout--warning" aria-label="Pre-release notice">
      <TriangleAlert aria-hidden="true" />
      <div className="vw-prerelease__body">
        <p className="vw-prerelease__text">{prerelease.notice}</p>
        {open && prerelease.incompleteScope.length > 0 && (
          <ul id={listId} className="vw-prerelease__list">
            {prerelease.incompleteScope.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        )}
      </div>
      {prerelease.incompleteScope.length > 0 && (
        <button type="button" className="btn btn--sm btn--ghost vw-prerelease__toggle" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          {open ? 'Hide incomplete scope' : 'Incomplete scope'}
        </button>
      )}
    </section>
  );
}
