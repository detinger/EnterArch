import { getEdition, type Project } from '@enterarch/archimate-core';
import { useStudio } from '../state/store.ts';

const SAVE_LABELS: Record<string, { full: string; short: string }> = {
  saved: { full: 'All changes saved', short: 'Saved' },
  pending: { full: 'Changes pending…', short: 'Pending…' },
  saving: { full: 'Saving…', short: 'Saving…' },
  conflict: { full: 'Storage conflict', short: 'Conflict' },
  error: { full: 'Save failed', short: 'Save failed' },
};

/** Autosave state. `compact` (Modeler ribbon) shows a short label with the full one as a tooltip. */
export function SaveStatus({ compact }: { compact?: boolean }) {
  const saveState = useStudio((s) => s.saveState);
  const label = SAVE_LABELS[saveState];
  return (
    <span className={`save-status save-status--${saveState}`} role="status" aria-live="polite" title={label.full}>
      <span className="save-status__dot" aria-hidden="true" />
      {compact ? label.short : label.full}
    </span>
  );
}

/**
 * Project name, edition (STYLE.md 5: the edition is always visible in the project header) and
 * revision. The revision counts saved changes; Projects → History lists earlier revisions.
 */
export function ProjectIdentity({ project }: { project: Project }) {
  const edition = getEdition(project.edition);
  return (
    <>
      <span className="shell__title" title={`${project.name} (revision ${project.revision})`}>
        {project.name}
      </span>
      <span className="badge badge--accent" title={`${edition.name} is provisional: ${edition.inventoryNote}`}>
        {edition.name} · provisional
      </span>
      <span className="subtle num project-rev" title={`Project revision ${project.revision}. It goes up by one with every saved change; Projects → History lists earlier revisions.`}>
        rev {project.revision}
      </span>
    </>
  );
}
