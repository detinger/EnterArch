import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, CircleCheck, FileDown, Info, TriangleAlert } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import { countBySeverity, validateProject } from '@enterarch/archimate-rules';
import { assembleHtml, buildBundle, matchPreset, previewManifest, publishFileName, PUBLISH_PRESETS, type PublishBundle, type PublishOptions } from '@enterarch/publisher';
import { REPLAY_MODES, runLabel, type RunRecord } from '@enterarch/simulation';
import template, { available } from 'virtual:viewer-template';
import { useStudio } from '../state/store.ts';
import { APP_VERSION, downloadText } from '../lib/util.ts';
import { NeedsProject, PageHeader } from './common.tsx';
import { PrereleaseNotice } from '../shell/Shell.tsx';

const templateBytes = new TextEncoder().encode(template).length;

export function PublishPage() {
  return <NeedsProject>{(p) => <Publish project={p} />}</NeedsProject>;
}

interface PublishSettings {
  scope: PublishOptions['scope'];
  viewIds: string[];
  includeDocumentation: boolean;
  includeProperties: boolean;
  includeScenarios: boolean;
  runIds: string[];
}

const settingsKey = (projectId: string) => `enterarch.publish.${projectId}`;

/** The last settings used for this project, limited to views and runs that still exist. */
function loadSettings(project: Project, runIds: string[]): PublishSettings {
  const fallback: PublishSettings = { ...PUBLISH_PRESETS[0].settings, viewIds: project.views.map((v) => v.id), runIds };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(settingsKey(project.id)) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return fallback;
    const r = raw as Partial<PublishSettings>;
    const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
    const ids = (v: unknown, known: string[], d: string[]) => (Array.isArray(v) ? known.filter((id) => v.includes(id)) : d);
    return {
      scope: r.scope === 'selected-content' ? 'selected-content' : 'full-model',
      viewIds: ids(r.viewIds, project.views.map((v) => v.id), fallback.viewIds),
      includeDocumentation: bool(r.includeDocumentation, true),
      includeProperties: bool(r.includeProperties, true),
      includeScenarios: bool(r.includeScenarios, false),
      runIds: ids(r.runIds, runIds, runIds),
    };
  } catch {
    return fallback;
  }
}

function Publish({ project }: { project: Project }) {
  const allRuns = useStudio((s) => s.runs);
  const runs = useMemo(() => allRuns.filter((r) => r.projectId === project.id) as unknown as RunRecord[], [allRuns, project.id]);
  const [settings, setSettings] = useState<PublishSettings>(() => loadSettings(project, runs.map((r) => r.id)));
  const { scope, viewIds, includeDocumentation, includeProperties, includeScenarios, runIds } = settings;
  const set = (patch: Partial<PublishSettings>) => setSettings((prev) => ({ ...prev, ...patch }));
  useEffect(() => {
    try {
      localStorage.setItem(settingsKey(project.id), JSON.stringify(settings));
    } catch {
      // Storage full or blocked: the settings still apply to this visit.
    }
  }, [project.id, settings]);
  const preset = matchPreset(settings);
  const chosenRuns = runs.filter((r) => runIds.includes(r.id));
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: true; file: string; bytes: number; bundle: PublishBundle } | { ok: false; errors: string[] } | null>(null);

  const options: PublishOptions = { scope, viewIds: scope === 'selected-content' ? viewIds : undefined, includeDocumentation, includeProperties, includeScenarios, runs: includeScenarios ? chosenRuns : [], appVersion: APP_VERSION };
  const manifest = useMemo(() => previewManifest(project, options), [project, settings, runs]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => countBySeverity(validateProject(project)), [project]);
  const blocked = counts.error > 0;

  const publish = async () => {
    setBusy(true);
    try {
      const result = await buildBundle(project, options);
      if (!result.ok) {
        setOutcome({ ok: false, errors: result.errors });
        return;
      }
      const html = assembleHtml(template, result.bundle);
      const file = publishFileName(project.name, new Date());
      downloadText(file, html, 'text/html');
      setOutcome({ ok: true, file, bytes: new TextEncoder().encode(html).length, bundle: result.bundle });
    } catch (e) {
      setOutcome({ ok: false, errors: [e instanceof Error ? e.message : String(e)] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader title="Publish" description="One self-contained HTML file. It opens offline from disk with no server, network or account, and stays read-only." />
      <PrereleaseNotice />
      {!available && (
        <div className="callout callout--warning" style={{ margin: '16px 0' }}>
          <TriangleAlert aria-hidden="true" />
          <div>
            The offline viewer template has not been built. Run <code>npm run build:viewer</code> and reload Studio. <code>npm run dev</code> builds it first.
          </div>
        </div>
      )}
      <div className="split" style={{ marginTop: 16 }}>
        <section className="card" aria-labelledby="pub-opts">
          <h3 id="pub-opts">What to publish</h3>
          <fieldset className="field publish-presets" style={{ border: 0, padding: 0 }}>
            <legend className="field__label">Sharing preset</legend>
            {PUBLISH_PRESETS.map((p) => (
              <label key={p.id} className={`publish-preset${preset?.id === p.id ? ' is-active' : ''}`}>
                <input type="radio" name="preset" checked={preset?.id === p.id} onChange={() => set(p.settings)} />
                <span>
                  <strong>{p.name}</strong>
                  <span className="hint">{p.description}</span>
                </span>
              </label>
            ))}
            {!preset && <p className="hint" style={{ margin: '4px 0 0' }}>Custom settings: they match none of the presets.</p>}
          </fieldset>
          <fieldset className="field" style={{ border: 0, padding: 0 }}>
            <legend className="field__label">Scope</legend>
            <label className="check">
              <input type="radio" name="scope" checked={scope === 'full-model'} onChange={() => set({ scope: 'full-model' })} /> Full model: every element, relationship and view
            </label>
            <label className="check">
              <input type="radio" name="scope" checked={scope === 'selected-content'} onChange={() => set({ scope: 'selected-content' })} /> Selected views only, and the concepts they show
            </label>
          </fieldset>
          {scope === 'selected-content' && (
            <fieldset className="field" style={{ border: 0, padding: 0 }}>
              <legend className="field__label">Views</legend>
              {project.views.map((v) => (
                <label key={v.id} className="check">
                  <input type="checkbox" checked={viewIds.includes(v.id)} onChange={(e) => set({ viewIds: e.target.checked ? [...viewIds, v.id] : viewIds.filter((x) => x !== v.id) })} /> {v.name}
                </label>
              ))}
            </fieldset>
          )}
          <fieldset className="field" style={{ border: 0, padding: 0 }}>
            <legend className="field__label">Content</legend>
            <label className="check">
              <input type="checkbox" checked={includeDocumentation} onChange={(e) => set({ includeDocumentation: e.target.checked })} /> Documentation text
            </label>
            <label className="check">
              <input type="checkbox" checked={includeProperties} onChange={(e) => set({ includeProperties: e.target.checked })} /> Properties
            </label>
            <label className="check">
              <input type="checkbox" checked={includeScenarios} onChange={(e) => set({ includeScenarios: e.target.checked })} /> Scenario overlays and run records
            </label>
          </fieldset>
          {includeScenarios && (
            <fieldset className="field" style={{ border: 0, padding: 0 }}>
              <legend className="field__label">Run records to include</legend>
              {runs.length === 0 ? (
                <p className="hint" style={{ margin: 0 }}>
                  This project has no stored runs. <Link to="/analyze?tab=simulation">Run a scenario</Link> first to include its replay.
                </p>
              ) : (
                <>
                  {runs.map((r) => (
                    <label key={r.id} className="check">
                      <input type="checkbox" checked={runIds.includes(r.id)} onChange={(e) => set({ runIds: e.target.checked ? [...runIds, r.id] : runIds.filter((x) => x !== r.id) })} />
                      <span>
                        {runLabel(r, (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}
                        {REPLAY_MODES.includes(r.mode) ? '' : ' (results only, no replay)'}
                        {r.modelRevision !== project.revision && <span className="badge badge--warning" style={{ marginLeft: 6 }}>earlier revision {r.modelRevision}</span>}
                      </span>
                    </label>
                  ))}
                  <p className="hint" style={{ margin: '4px 0 0' }}>
                    Readers can replay impact, behaviour and migration runs on the views. Each run carries its parameters, event trace and results, including element names.
                    {scope === 'selected-content' && ' Runs that mention concepts outside the selected views are left out.'}
                  </p>
                </>
              )}
            </fieldset>
          )}
          <div className="callout" style={{ marginTop: 8 }}>
            <Info aria-hidden="true" />
            <div>Everything in the file can be read by anyone who receives it. Excluded content is removed from the file, not hidden.</div>
          </div>
        </section>

        <div className="stack">
          <section className="card" aria-labelledby="pub-manifest">
            <h3 id="pub-manifest">File contents</h3>
            <div className="manifest">
              <Kpi label="Views" value={manifest.views.length} />
              <Kpi label="Elements" value={manifest.elements} />
              <Kpi label="Relationships" value={manifest.relationships} />
              <Kpi label="Scenarios" value={manifest.scenarios} />
              <Kpi label="Run records" value={manifest.runs} />
              <Kpi label="Estimated size" value={available ? formatBytes(manifest.estimatedBytes(templateBytes)) : '—'} />
            </div>
            {manifest.redactions.length > 0 && (
              <>
                <h4>Removed from the file</h4>
                <ul className="compact-list">{manifest.redactions.map((r) => <li key={r}>{r}</li>)}</ul>
              </>
            )}
          </section>
          <section className="card" aria-labelledby="pub-gate">
            <h3 id="pub-gate">Checks</h3>
            {blocked ? (
              <div className="callout callout--error">
                <CircleAlert aria-hidden="true" />
                <div>
                  The model has {counts.error} validation error{counts.error === 1 ? '' : 's'}. Publishing is blocked until they are fixed. <Link to="/modeler">Open the Modeler</Link> and see the Validation tab.
                </div>
              </div>
            ) : (
              <div className="callout callout--success">
                <CircleCheck aria-hidden="true" />
                <div>
                  No validation errors. {counts.warning} warning{counts.warning === 1 ? '' : 's'} and {counts.recommendation} recommendation{counts.recommendation === 1 ? '' : 's'} will not block publishing.
                </div>
              </div>
            )}
            <p className="hint">
              The file records EnterArch {APP_VERSION}, the notation, rules and inventory revisions, project revision {project.revision} and a snapshot hash. It states the provisional ArchiMate 4 scope and makes no conformance claim.
            </p>
            <button type="button" className="btn btn--primary" disabled={!available || blocked || busy || (scope === 'selected-content' && viewIds.length === 0)} onClick={() => void publish()}>
              <FileDown size={16} /> {busy ? 'Publishing…' : 'Publish HTML'}
            </button>
          </section>
          {outcome?.ok === false && (
            <div className="callout callout--error" role="alert">
              <CircleAlert aria-hidden="true" />
              <div>
                <strong>Publishing refused</strong>
                <ul className="compact-list">{outcome.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul>
              </div>
            </div>
          )}
          {outcome?.ok && (
            <div className="callout callout--success" role="status">
              <CircleCheck aria-hidden="true" />
              <div>
                <strong>Downloaded {outcome.file}</strong> ({formatBytes(outcome.bytes)}). It contains {outcome.bundle.includes.views} views, {outcome.bundle.includes.elements} elements and {outcome.bundle.includes.relationships} relationships from revision {outcome.bundle.snapshot.revision}. Hash <code>{outcome.bundle.snapshot.hash.slice(0, 12)}…</code>. Open it from disk in any current browser.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="kpi">
      <div className="kpi__label">{label}</div>
      <div className="kpi__value">{value}</div>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
