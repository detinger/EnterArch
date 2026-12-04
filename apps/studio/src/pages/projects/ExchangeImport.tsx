import { useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, Download, TriangleAlert } from 'lucide-react';
import { createId, typeLabel, type Project } from '@enterarch/archimate-core';
import { countBySeverity } from '@enterarch/archimate-rules';
import { applyMigration, parseExchangeXml, planMigration, type ElementAction, type ImportIssue, type MigrationDecisions, type MigrationOutcome, type MigrationPlan, type ParseResult, type RelationshipAction } from '@enterarch/io';
import { Dialog } from '../../components/Overlay.tsx';
import { downloadBlob, downloadText } from '../../lib/util.ts';

const MAPPING_BADGE: Record<string, string> = { same: '', merged: 'badge--primary', moved: 'badge--accent', removed: 'badge--warning', unknown: 'badge--error' };

function actionLabel(a: ElementAction | RelationshipAction): string {
  if (a.action === 'drop') return 'Drop';
  if (a.action === 'keep') return 'Keep';
  const to = typeLabel('archimate-4', a.to);
  return 'domainContext' in a && a.domainContext ? `Convert to ${to} (${a.domainContext})` : `Convert to ${to}`;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function Issues({ issues, limit = 12 }: { issues: ImportIssue[]; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? issues : issues.slice(0, limit);
  return (
    <>
      <ul className="compact-list">
        {shown.map((i, n) => (
          <li key={`${i.code}-${n}`}>
            <span className={`badge ${i.severity === 'error' ? 'badge--error' : i.severity === 'warning' ? 'badge--warning' : ''}`}>{i.severity}</span> <code>{i.code}</code> {i.message}
          </li>
        ))}
      </ul>
      {issues.length > limit && !all && (
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setAll(true)}>
          Show all {issues.length}
        </button>
      )}
    </>
  );
}

function DecisionSelect<A extends ElementAction | RelationshipAction>({ id, label, proposed, alternatives, value, onChange }: { id: string; label: string; proposed: A; alternatives: A[]; value: A | undefined; onChange: (a: A | null) => void }) {
  const options = [proposed, ...alternatives.filter((a) => !same(a, proposed))];
  const current = value ? options.findIndex((o) => same(o, value)) : 0;
  return (
    <select className="select select--sm" id={id} aria-label={label} value={Math.max(0, current)} onChange={(e) => (Number(e.target.value) === 0 ? onChange(null) : onChange(options[Number(e.target.value)]))}>
      {options.map((o, i) => (
        <option key={i} value={i}>
          {actionLabel(o)}
          {i === 0 ? ' (proposed)' : ''}
        </option>
      ))}
    </select>
  );
}

/**
 * Staged import of an Open Group exchange file or an Archi model (PLAN.md 2.2): parse with a
 * loss report, preview the ArchiMate 3.x → 4 migration, let the user decide each ambiguous
 * mapping, validate the result, and only then commit. The source file is never changed and
 * stays downloadable. An Archi model arrives already parsed (`parsed`), because an archive is
 * unpacked asynchronously; `original` then holds the file's bytes for download.
 */
export function ExchangeImport({
  fileName,
  text,
  sha256,
  source = 'exchange',
  parsed: given,
  original,
  onCancel,
  onCommit,
}: {
  fileName: string;
  text: string;
  sha256: string;
  source?: 'exchange' | 'archi';
  parsed?: ParseResult;
  original?: Uint8Array<ArrayBuffer>;
  onCancel: () => void;
  onCommit: (p: Project) => void;
}) {
  const archi = source === 'archi';
  const parsed = useMemo(() => given ?? parseExchangeXml(text), [given, text]);
  const sourceFormat = archi && parsed.detected.schemaVersion ? `${parsed.detected.format}, model version ${parsed.detected.schemaVersion}` : undefined;
  const plan = useMemo<{ plan?: MigrationPlan; error?: string }>(() => {
    if (!parsed.ok || !parsed.model) return {};
    try {
      return { plan: planMigration(parsed.model) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [parsed]);
  const modelName = parsed.model?.names[0]?.value || fileName.replace(/\.(xml|archimate)$/i, '');
  const [name, setName] = useState(modelName);
  const [decisions, setDecisions] = useState<MigrationDecisions>({});
  const [showAll, setShowAll] = useState(false);
  // Ids and time are fixed for the dialog so re-validation after each decision is stable.
  const [projectId] = useState(() => createId('prj'));
  const [now] = useState(() => new Date().toISOString());
  const p = plan.plan;
  const decide = (id: string, a: ElementAction | RelationshipAction | null) =>
    setDecisions((d) => {
      const next = { ...d };
      if (a) next[id] = a;
      else delete next[id];
      return next;
    });
  // Migration and destination validation re-run on every decision: they take well under a second even for large models.
  const outcome = useMemo<{ result?: MigrationOutcome; error?: string } | null>(() => {
    if (!parsed.model || !p) return null;
    try {
      const result = applyMigration(parsed.model, p, decisions, { projectId, name: modelName, now, source: { fileName, sha256 }, ...(sourceFormat ? { sourceFormat } : {}) });
      const project: Project = {
        ...result.project,
        origin: result.project.origin ?? {
          kind: 'exchange-xml',
          fileName,
          sha256,
          sourceFormat: parsed.detected.format,
          sourceEdition: p.sourceEdition,
          importedAt: now,
          losses: result.losses.length + parsed.issues.filter((i) => i.severity !== 'info').length,
          decisions: result.decisionsApplied,
        },
      };
      return { result: { ...result, project } };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [parsed, p, decisions, projectId, modelName, now, fileName, sha256, sourceFormat]);
  const counts = outcome?.result ? countBySeverity(outcome.result.diagnostics) : null;
  const canCommit = !!outcome?.result && counts?.error === 0;
  const commit = () => outcome?.result && onCommit({ ...outcome.result.project, name: name.trim() || modelName });
  // Items that need a decision first, then other changes, then (optionally) unchanged ones; plan order within each group.
  const byNeed = <T extends { needsDecision: boolean }>(xs: T[]) => [...xs.filter((x) => x.needsDecision), ...xs.filter((x) => !x.needsDecision)];
  const elementItems = p ? byNeed(p.elements.filter((e) => showAll || e.needsDecision || e.mapping !== 'same')) : [];
  const relItems = p ? byNeed(p.relationships.filter((r) => showAll || r.needsDecision || r.status !== 'kept')) : [];
  const nm = (id: string) => parsed.model?.elements.find((e) => e.identifier === id)?.names[0]?.value || id;

  return (
    <Dialog
      title={archi ? 'Import Archi model' : 'Import exchange file'}
      size="lg"
      onClose={onCancel}
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => (original ? downloadBlob(fileName, new Blob([original], { type: 'application/octet-stream' })) : downloadText(fileName, text, 'application/xml'))}
          >
            <Download size={16} /> Download original file
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          {p && (
            <button type="button" className="btn btn--primary" disabled={!canCommit} onClick={commit} title={canCommit ? undefined : 'The migrated project must have no validation errors.'}>
              Commit import
            </button>
          )}
        </>
      }
    >
      <div className="kv">
        <span>File</span>
        <span>{fileName}</span>
        <span>SHA-256</span>
        <span className="mono">{sha256}</span>
        <span>Detected format</span>
        <span>
          {parsed.detected.format}
          {parsed.detected.schemaVersion ? ` (${archi ? 'model version' : 'schema'} ${parsed.detected.schemaVersion})` : ''}
        </span>
        {parsed.model && (
          <>
            <span>Content</span>
            <span className="num">
              {parsed.model.elements.length} elements, {parsed.model.relationships.length} relationships, {parsed.model.views.length} views
            </span>
          </>
        )}
      </div>
      {archi ? (
        <p className="hint">
          The Archi model is read directly, the way Archi’s own exchange export would write it: folders, views and shapes nested inside other shapes come across at their positions in the view. Sketch and canvas views, images and colours are left out and listed in the read report. Models saved by Archi 3 or earlier (ArchiMate 2) are refused. ArchiMate 3.x content is migrated to the provisional ArchiMate 4 inventory below.
        </p>
      ) : (
        <p className="hint">The adapter is pinned to the Open Group Model Exchange File Format 3.1 schemas and tested with original fixtures only, not with files exported by other tools. ArchiMate 3.x content is migrated to the provisional ArchiMate 4 inventory below.</p>
      )}

      {!parsed.ok ? (
        <div className="callout callout--error">
          <CircleAlert aria-hidden="true" />
          <div>
            <strong>The file cannot be imported.</strong> Nothing was changed.
            <Issues issues={parsed.issues.filter((i) => i.severity === 'error')} />
          </div>
        </div>
      ) : (
        <>
          {parsed.issues.length > 0 && (
            <details>
              <summary>Read report: {parsed.issues.length} items not carried over or changed while reading</summary>
              <Issues issues={parsed.issues} />
            </details>
          )}
          {plan.error && (
            <div className="callout callout--error">
              <CircleAlert aria-hidden="true" />
              <div>Migration preview failed: {plan.error}</div>
            </div>
          )}
          {p && (
            <section className="stack stack--sm" style={{ marginTop: 12 }}>
              <h4>ArchiMate 3.x → 4 migration preview</h4>
              <div className="field" style={{ maxWidth: 420 }}>
                <label htmlFor="xi-name">Project name</label>
                <input id="xi-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <p className="num">
                {p.summary.same} unchanged · {p.summary.merged} merged · {p.summary.moved} moved · {p.summary.removed} removed · {p.summary.unknown} unknown ·{' '}
                <strong>{p.summary.needsDecision} need a decision</strong>
              </p>
              <details>
                <summary>How the migration maps ArchiMate 3.x to 4 ({p.conventions.length} rules)</summary>
                <ul className="conventions">
                  {p.conventions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </details>
              <label className="check">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show unchanged items too
              </label>
              {elementItems.length > 0 && (
                <div className="table-wrap" style={{ maxHeight: 300 }}>
                  <table className="table table--compact">
                    <caption className="visually-hidden">Element mappings</caption>
                    <thead>
                      <tr>
                        <th>Element</th>
                        <th>3.x type</th>
                        <th>Mapping</th>
                        <th>Decision</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {elementItems.map((e) => (
                        <tr key={e.id}>
                          <td>
                            {e.name || e.id}
                            {e.needsDecision && <span className="badge badge--accent" style={{ marginLeft: 4 }}>decide</span>}
                          </td>
                          <td>{e.from}</td>
                          <td>
                            <span className={`badge ${MAPPING_BADGE[e.mapping] ?? ''}`}>{e.mapping}</span>
                          </td>
                          <td>
                            <DecisionSelect id={`xi-${e.id}`} label={`Decision for ${e.name || e.id}`} proposed={e.proposed} alternatives={e.alternatives} value={decisions[e.id] as ElementAction | undefined} onChange={(a) => decide(e.id, a)} />
                          </td>
                          <td className="hint">{e.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {relItems.length > 0 && (
                <div className="table-wrap" style={{ maxHeight: 260 }}>
                  <table className="table table--compact">
                    <caption className="visually-hidden">Relationship mappings</caption>
                    <thead>
                      <tr>
                        <th>Relationship</th>
                        <th>Status</th>
                        <th>Decision</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {relItems.map((r) => (
                        <tr key={r.id}>
                          <td>
                            {r.type}: {nm(r.source)} → {nm(r.target)}
                            {r.needsDecision && <span className="badge badge--accent" style={{ marginLeft: 4 }}>decide</span>}
                          </td>
                          <td>
                            <span className={`badge${r.status === 'kept' ? '' : ' badge--warning'}`}>{r.status}</span>
                          </td>
                          <td>
                            <DecisionSelect id={`xi-${r.id}`} label={`Decision for relationship ${r.id}`} proposed={r.proposed} alternatives={r.alternatives} value={decisions[r.id] as RelationshipAction | undefined} onChange={(a) => decide(r.id, a)} />
                          </td>
                          <td className="hint">{r.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {p.views.length > 0 && (
                <details>
                  <summary>Views ({p.views.length})</summary>
                  <ul className="compact-list">
                    {p.views.map((v) => (
                      <li key={v.id}>
                        {v.name || v.id}: {v.nodesKept} shapes kept, {v.nodesDropped} dropped{v.nestedFlattened ? `, ${v.nestedFlattened} nested shapes flattened` : ''}
                        {v.connectionsDropped ? `, ${v.connectionsDropped} connections dropped` : ''}
                        {v.notes.length ? ` (${v.notes.join('; ')})` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
          {outcome?.error && (
            <div className="callout callout--error" style={{ marginTop: 12 }}>
              <CircleAlert aria-hidden="true" />
              <div>Migration failed: {outcome.error}</div>
            </div>
          )}
          {outcome?.result && counts && (
            <div className="stack stack--sm" style={{ marginTop: 12 }} role="status">
              <div className={`callout ${counts.error ? 'callout--error' : 'callout--success'}`}>
                {counts.error ? <CircleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
                <div>
                  Destination validation: {counts.error} errors, {counts.warning} warnings, {counts.recommendation} recommendations.
                  {counts.error > 0 ? ' Change the decisions above (for example drop or convert the relationships listed); validation reruns after each change.' : ' The migrated project can be committed.'}
                  {counts.error > 0 && (
                    <ul className="compact-list">
                      {outcome.result.diagnostics
                        .filter((d) => d.severity === 'error')
                        .slice(0, 10)
                        .map((d) => (
                          <li key={d.id}>{d.message}</li>
                        ))}
                    </ul>
                  )}
                </div>
              </div>
              {outcome.result.losses.length > 0 && (
                <div className="callout callout--warning">
                  <TriangleAlert aria-hidden="true" />
                  <div>
                    <strong>{outcome.result.losses.length} items not carried over.</strong> They are recorded with the project's import origin; the original file is unchanged.
                    <Issues issues={outcome.result.losses} limit={8} />
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
