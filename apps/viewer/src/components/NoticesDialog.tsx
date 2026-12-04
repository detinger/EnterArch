import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { LicenseNotice, PublishBundle } from '@enterarch/publisher/read';
import { formatDate } from './Header.tsx';

/** Third-party notices embedded at build time, plus the bundle's generator provenance. */
export function NoticesDialog(props: { open: boolean; onClose: () => void; notices: LicenseNotice[]; bundle: PublishBundle }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (props.open && !dialog.open) dialog.showModal();
    if (!props.open && dialog.open) dialog.close();
  }, [props.open]);

  const g = props.bundle.generator;
  return (
    <dialog
      ref={ref}
      className="vw-dialog dialog"
      aria-labelledby="vw-notices-title"
      onClose={props.onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div className="dialog__header">
        <h2 id="vw-notices-title">Notices</h2>
        <button type="button" className="btn btn--sm btn--icon btn--ghost" aria-label="Close notices" onClick={props.onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog__body">
        <section className="vw-section">
          <h3 className="vw-section__title">About this file</h3>
          <p className="prose">
            A read-only, self-contained EnterArch publication. It works offline and makes no network requests. Everything embedded in it is readable by anyone who has the file.
          </p>
          <dl className="vw-fields">
            <dt>Generator</dt>
            <dd>
              {g.app} {g.version}
            </dd>
            <dt>Published</dt>
            <dd>
              <time dateTime={props.bundle.publishedAt}>{formatDate(props.bundle.publishedAt)}</time>
            </dd>
            <dt>Inventory</dt>
            <dd className="mono">{g.inventoryRevision}</dd>
            <dt>Rules</dt>
            <dd className="mono">{g.rulesRevision}</dd>
            <dt>Notation</dt>
            <dd className="mono">{g.notationRevision}</dd>
            <dt>Renderer</dt>
            <dd className="mono">{g.rendererRevision}</dd>
            <dt>Snapshot</dt>
            <dd className="mono vw-break">{props.bundle.snapshot.hash}</dd>
          </dl>
          <p className="hint">
            Made with EnterArch, a non-profit project for educational use only. ArchiMate® is a registered trademark of The Open Group. This file is not
            certified by The Open Group and is not a conformance claim.
          </p>
        </section>
        <section className="vw-section">
          <h3 className="vw-section__title">
            Third-party software <span className="num subtle">({props.notices.length})</span>
          </h3>
          {props.notices.length === 0 ? (
            <p className="hint">No third-party notices are embedded in this build (development mode).</p>
          ) : (
            <ul className="vw-notices">
              {props.notices.map((n) => (
                <li key={n.name}>
                  <details>
                    <summary>
                      <span className="vw-notice__name">{n.name}</span> <span className="num subtle">{n.version}</span> · {n.license}
                    </summary>
                    <pre className="vw-license">{n.text}</pre>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <div className="dialog__footer">
        <button type="button" className="btn btn--primary" onClick={props.onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
