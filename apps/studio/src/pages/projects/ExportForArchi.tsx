import { useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, Download, Info, TriangleAlert } from 'lucide-react';
import { getEdition, typeLabel, type Legacy32MappingKind, type Project } from '@enterarch/archimate-core';
import { exportArchimate3, serializeArchiModel } from '@enterarch/io';
import { Dialog } from '../../components/Overlay.tsx';
import { APP_VERSION, downloadText, slug } from '../../lib/util.ts';
import { Issues } from './ExchangeImport.tsx';

const KIND_LABEL: Record<Legacy32MappingKind, string> = {
  approximated: 'nearest type',
  defaulted: 'layer assumed',
  restored: '3.2 type restored',
  split: 'layer type',
  same: 'same',
};
const KIND_BADGE: Record<Legacy32MappingKind, string> = { approximated: 'badge--warning', defaulted: 'badge--warning', restored: 'badge--accent', split: 'badge--primary', same: '' };
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const KIND_ORDER: Legacy32MappingKind[] = ['approximated', 'defaulted', 'restored', 'split', 'same'];

/**
 * Export for Archi (and other tools that read ArchiMate 3.2): the project written as 3.2 content
 * in the Open Group exchange format, with every type change and omission listed before download.
 */
export function ExportForArchi({ project, onClose }: { project: Project; onClose: () => void }) {
  const [now] = useState(() => new Date().toISOString());
  const out = useMemo(() => exportArchimate3(project, { now, appVersion: APP_VERSION }), [project, now]);
  const [showSplit, setShowSplit] = useState(false);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const archimate = useMemo(() => (out.model ? serializeArchiModel(out.model) : null), [out]);
  const edition = getEdition(project.edition);
  const changes = out.mappings.filter((m) => m.kind !== 'same').sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));
  const needsLook = changes.filter((m) => m.kind === 'approximated' || m.kind === 'defaulted');
  const shown = showSplit ? changes : changes.filter((m) => m.kind !== 'split');
  const warnings = out.issues.filter((i) => i.severity !== 'info');
  const notes = out.issues.filter((i) => i.severity === 'info');
  const s = out.summary;
  const archiName = `${slug(project.name)}.archimate`;
  // Not ".archimate…": that name would invite File → Open, which reads only Archi's own format.
  const exchangeName = `${slug(project.name)}.exchange.xml`;
  const save = (name: string, text: string | null) => {
    if (!text) return;
    downloadText(name, text, 'application/xml');
    setDownloaded(name);
  };

  return (
    <Dialog
      title="Export for Archi"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" disabled={!out.xml} onClick={() => save(exchangeName, out.xml)}>
            <Download size={16} /> Exchange XML
          </button>
          <button type="button" className="btn btn--primary" disabled={!archimate} onClick={() => save(archiName, archimate)}>
            <Download size={16} /> Download {archiName}
          </button>
        </>
      }
    >
      <p>
        Writes “{project.name}” as <strong>ArchiMate 3.2</strong>, as an Archi model file or in the Open Group exchange format.
      </p>
      <div className="callout" style={{ marginBottom: 12 }} aria-labelledby="archi-steps-title">
        <Info aria-hidden="true" />
        <div>
          <strong id="archi-steps-title">Open it in Archi</strong>
          <ol className="compact-list" style={{ margin: '4px 0' }}>
            <li>
              Download <code>{archiName}</code> and open it in Archi with <strong>File → Open…</strong>, or double-click it. It needs Archi 5.
            </li>
            <li>
              Run <strong>Tools → Validate Model</strong> to check the relationships against ArchiMate 3.2.
            </li>
            <li>Save it in Archi to keep working there.</li>
          </ol>
          <span className="hint">
            <strong>Exchange XML</strong> is the Open Group standard format, for Archi 4 and other tools. Archi reads it only through <strong>File → Import → Model From Open Exchange File…</strong>. File → Open fails on it with “Package with uri … not found”.
          </span>
        </div>
      </div>
      <p className="hint">
        The project uses {edition.name} (provisional). ArchiMate 3.2 has a separate type per layer where ArchiMate 4 has one Common Domain type with a domain context, and it still has types that ArchiMate 4 removed. The table lists every element whose type
        changes on the way.
      </p>
      {out.xml ? (
        <div className={`callout ${needsLook.length ? 'callout--warning' : 'callout--success'}`} role="status">
          {needsLook.length ? <TriangleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
          <div>
            {count(s.elements, 'element')}, {count(s.relationships, 'relationship')}, {count(s.views, 'view')}. Types:{' '}
            {[
              `${s.same} unchanged`,
              s.split && `${s.split} written as layer types`,
              s.restored && `${s.restored} restored 3.2 ${s.restored === 1 ? 'type' : 'types'}`,
              s.defaulted && `${s.defaulted} with the business layer assumed`,
              s.approximated && `${s.approximated} written as the nearest type`,
            ]
              .filter(Boolean)
              .join(', ')}
            .{needsLook.length > 0 && ' Check the highlighted elements: setting their domain context in the Inspector gives an exact 3.2 type.'}
          </div>
        </div>
      ) : (
        <div className="callout callout--error" role="status">
          <CircleAlert aria-hidden="true" />
          <div>{out.issues.find((i) => i.severity === 'error')?.message}</div>
        </div>
      )}

      {changes.length > 0 && (
        <section style={{ marginTop: 12 }}>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <h4 style={{ margin: 0 }}>Type changes ({changes.length})</h4>
            {s.split > 0 && (
              <label className="cluster" style={{ gap: 6 }}>
                <input type="checkbox" checked={showSplit} onChange={(e) => setShowSplit(e.target.checked)} /> Show the {s.split} layer types too
              </label>
            )}
          </div>
          {shown.length > 0 ? (
            <div className="table-wrap" style={{ maxHeight: 300, marginTop: 8 }}>
              <table className="table table--compact">
                <caption className="visually-hidden">Type changes from ArchiMate 4 to 3.2</caption>
                <thead>
                  <tr>
                    <th>Element</th>
                    <th>ArchiMate 4</th>
                    <th>ArchiMate 3.2 (Archi)</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((m) => (
                    <tr key={m.elementId}>
                      <td>{m.name || m.elementId}</td>
                      <td>
                        {typeLabel(project.edition, m.from)}
                        {m.domainContext ? ` (${m.domainContext})` : ''}
                      </td>
                      <td>
                        {m.toName} <span className={`badge ${KIND_BADGE[m.kind]}`}>{KIND_LABEL[m.kind]}</span>
                      </td>
                      <td className="hint">{m.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hint">Only Common Domain types written as their layer types (for example Process with the business context as Business Process).</p>
          )}
        </section>
      )}

      {warnings.length > 0 && (
        <section style={{ marginTop: 12 }}>
          <h4 style={{ margin: '0 0 4px' }}>To check</h4>
          <Issues issues={warnings} />
        </section>
      )}
      {notes.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary>Other notes ({notes.length})</summary>
          <Issues issues={notes} />
        </details>
      )}
      <p className="hint" aria-live="polite" style={{ marginTop: 12, marginBottom: 0 }}>
        {downloaded === archiName ? `Downloaded ${archiName}. Open it in Archi with File → Open… or a double-click.` : downloaded === exchangeName ? `Downloaded ${exchangeName}. In Archi, import it with File → Import → Model From Open Exchange File….` : ''}
      </p>
    </Dialog>
  );
}
