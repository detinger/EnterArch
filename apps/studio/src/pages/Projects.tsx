import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleAlert, Copy, Download, FileOutput, FolderOpen, Trash2, Upload } from 'lucide-react';
import { diffProjects, duplicateProject, type Project, type ProjectDiff } from '@enterarch/archimate-core';
import { countBySeverity, validateProject } from '@enterarch/archimate-rules';
import { exportBackup, importBackup, type RestoreResult } from '@enterarch/repository';
import { useStudio } from '../state/store.ts';
import { downloadText, slug } from '../lib/util.ts';
import { Dialog } from '../components/Overlay.tsx';
import { PageHeader } from './common.tsx';
import { RevisionDiff } from '../components/RevisionDiff.tsx';
import { ExchangeImport } from './projects/ExchangeImport.tsx';
import { ExportForArchi } from './projects/ExportForArchi.tsx';
import { isArchiModel, isExchangeXml, isZipArchive, parseArchiFile, type ParseResult } from '@enterarch/io';

function StagedImport({ fileName, result, onCommit, onCancel }: { fileName: string; result: RestoreResult; onCommit: (p: Project) => void; onCancel: () => void }) {
  const diagnostics = result.ok ? validateProject(result.project) : [];
  const counts = countBySeverity(diagnostics);
  return (
    <Dialog
      title="Staged import"
      onClose={onCancel}
      footer={
        <>
          {!result.ok && (
            <button type="button" className="btn" onClick={() => downloadText(fileName, result.original, 'application/json')}>
              <Download size={16} /> Download original file
            </button>
          )}
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          {result.ok && (
            <button type="button" className="btn btn--primary" onClick={() => onCommit(result.project)}>
              Commit import
            </button>
          )}
        </>
      }
    >
      <div className="kv">
        <span>File</span>
        <span>{fileName}</span>
        <span>Format</span>
        <span>EnterArch JSON (native)</span>
        {result.ok && (
          <>
            <span>Edition</span>
            <span>{result.project.edition}</span>
            <span>Content</span>
            <span className="num">
              {Object.keys(result.project.elements).length} elements, {Object.keys(result.project.relationships).length} relationships, {result.project.views.length} views,{' '}
              {result.runs.length} runs
            </span>
          </>
        )}
      </div>
      {!result.ok ? (
        <div className="callout callout--error">
          <CircleAlert aria-hidden="true" />
          <div>
            <strong>The file failed schema validation and cannot be committed.</strong> Nothing was changed. The original file stays available for download and repair.
            <ul className="compact-list" style={{ marginTop: 6 }}>
              {result.issues.slice(0, 12).map((i) => (
                <li key={i} className="mono">
                  {i}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <>
          {result.warnings.map((w) => (
            <p key={w} className="hint">
              {w}
            </p>
          ))}
          <div className={`callout${counts.error ? ' callout--warning' : ' callout--success'}`}>
            <CircleAlert aria-hidden="true" />
            <div>
              Semantic validation: {counts.error} errors, {counts.warning} warnings, {counts.recommendation} recommendations.
              {counts.error > 0 && ' The project can be committed for repair, but it cannot be published until the errors are fixed. New edits may not add errors.'}
            </div>
          </div>
          {counts.error > 0 && (
            <ul className="compact-list" style={{ marginTop: 8 }}>
              {diagnostics
                .filter((d) => d.severity === 'error')
                .slice(0, 10)
                .map((d) => (
                  <li key={d.id}>{d.message}</li>
                ))}
            </ul>
          )}
          <p className="hint">Archi models (.archimate) and Open Group exchange XML (3.1) are imported through the same button, with a migration preview.</p>
        </>
      )}
    </Dialog>
  );
}

function History({ project }: { project: Project }) {
  const repo = useStudio((s) => s.repo);
  const saveState = useStudio((s) => s.saveState);
  const [revs, setRevs] = useState<{ revision: number; savedAt: string; checkpoint?: string }[]>([]);
  const [label, setLabel] = useState('');
  const [compare, setCompare] = useState<{ rev: number; diff: ProjectDiff } | null>(null);
  const toast = useStudio((s) => s.toast);
  useEffect(() => {
    if (repo) void repo.revisions(project.id).then(setRevs);
  }, [repo, project.id, saveState]);
  const checkpoint = async () => {
    if (!repo) return;
    await useStudio.getState().saveNow();
    const p = useStudio.getState().history!.present;
    const next = { ...p, revision: p.revision + 1, updatedAt: new Date().toISOString() };
    const res = await repo.save(next, useStudio.getState().savedRevision, { checkpoint: label.trim() || 'Checkpoint' });
    if (res.ok) {
      useStudio.setState((s) => ({ history: s.history && { ...s.history, present: next }, savedRevision: res.revision }));
      setLabel('');
      setRevs(await repo.revisions(project.id));
      toast('Checkpoint saved. It is kept when old revisions are pruned.', 'success');
    } else toast(res.message, 'error');
  };
  const doCompare = async (rev: number) => {
    const old = await repo?.loadRevision(project.id, rev);
    if (!old) return;
    setCompare({ rev, diff: diffProjects(old, project) });
  };
  return (
    <section className="card">
      <div className="card__title">
        <h3>History of “{project.name}”</h3>
      </div>
      <div className="cluster" style={{ marginBottom: 12 }}>
        <input className="input input--sm" placeholder="Checkpoint label" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Checkpoint label" />
        <button type="button" className="btn btn--sm" onClick={() => void checkpoint()}>
          Save checkpoint
        </button>
      </div>
      {project.origin && (
        <p className="hint">
          Imported from {project.origin.fileName} ({project.origin.sourceFormat}, {project.origin.sourceEdition}) on {new Date(project.origin.importedAt).toLocaleString()}: {project.origin.decisions} proposed mappings overridden, {project.origin.losses} items
          not carried over. SHA-256 <code title={project.origin.sha256}>{project.origin.sha256.slice(0, 12)}…</code>
        </p>
      )}
      <p className="hint">
        To continue in Archi, use <strong>Export for Archi</strong> in the project list: it writes the model as ArchiMate 3.2 and lists every type change. The EnterArch backup (.enterarch.json) keeps everything, including ArchiMate 4 types, scenarios and runs.
      </p>
      <div className="table-wrap" style={{ maxHeight: 260 }}>
        <table className="table table--compact">
          <thead>
            <tr>
              <th className="num">Revision</th>
              <th>Saved</th>
              <th>Checkpoint</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {revs.map((r) => (
              <tr key={r.revision}>
                <td className="num">{r.revision}</td>
                <td>{new Date(r.savedAt).toLocaleString()}</td>
                <td>{r.checkpoint ?? ''}</td>
                <td>
                  {r.revision !== project.revision && (
                    <button type="button" className="btn btn--sm btn--ghost" onClick={() => void doCompare(r.revision)}>
                      Compare with current
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {compare && (
        <div className="compare" style={{ marginTop: 12 }}>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <h4>
              Revision {compare.rev} → current ({project.revision})
            </h4>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setCompare(null)}>
              Close comparison
            </button>
          </div>
          <RevisionDiff diff={compare.diff} edition={project.edition} fromLabel={`Revision ${compare.rev}`} toLabel="current" />
        </div>
      )}
    </section>
  );
}

export function ProjectsPage() {
  const projects = useStudio((s) => s.projects);
  const current = useStudio((s) => s.history?.present ?? null);
  const repo = useStudio((s) => s.repo);
  const { createProject, openProject, deleteProject, adoptProject, toast } = useStudio.getState();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [staged, setStaged] = useState<{ fileName: string; result: RestoreResult } | null>(null);
  const [stagedXml, setStagedXml] = useState<{ fileName: string; text: string; sha256: string; archi?: { parsed: ParseResult; original: Uint8Array<ArrayBuffer> } } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);
  const [archiExport, setArchiExport] = useState<Project | null>(null);

  const onFile = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha = async () => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    // Archi saves a model with images as a zip archive, still named .archimate.
    const zip = isZipArchive(bytes);
    const text = zip ? '' : new TextDecoder().decode(bytes);
    if (zip || isArchiModel(text) || (/\.archimate$/i.test(file.name) && !isExchangeXml(text))) {
      const parsed = await parseArchiFile(bytes);
      setStagedXml({ fileName: file.name, text, sha256: await sha(), archi: { parsed, original: bytes } });
      return;
    }
    if (/\.xml$/i.test(file.name) || isExchangeXml(text)) {
      setStagedXml({ fileName: file.name, text, sha256: await sha() });
      return;
    }
    setStaged({ fileName: file.name, result: importBackup(text) });
  };

  const backup = async (id: string) => {
    const loaded = await repo?.load(id);
    if (!loaded) return;
    const runs = await repo!.listRuns(id);
    downloadText(`${slug(loaded.project.name)}.enterarch.json`, exportBackup(loaded.project, runs), 'application/json');
  };

  const exportForArchi = async (id: string) => {
    if (current?.id === id) {
      await useStudio.getState().saveNow();
      setArchiExport(useStudio.getState().history!.present);
      return;
    }
    const loaded = await repo?.load(id);
    if (loaded) setArchiExport(loaded.project);
  };

  const duplicate = async (id: string) => {
    const loaded = await repo?.load(id);
    if (!loaded) return;
    await adoptProject(duplicateProject(loaded.project, `${loaded.project.name} (copy)`));
    toast('Project duplicated.', 'success');
  };

  return (
    <div className="page">
      <PageHeader
        title="Projects"
        description="Projects are stored in this browser (IndexedDB) with revision history. Export a backup to move them between browsers."
        actions={
          <label className="btn">
            <Upload size={16} /> Import file
            <input
              type="file"
              accept=".json,.xml,.archimate,application/json,application/xml,text/xml"
              className="visually-hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
                e.target.value = '';
              }}
            />
          </label>
        }
      />
      <div className="split">
        <form
          className="card"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            await createProject(name.trim(), desc.trim());
            setName('');
            setDesc('');
            navigate('/modeler');
          }}
        >
          <h3>New project</h3>
          <div className="field">
            <label htmlFor="np-name">Name</label>
            <input id="np-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="np-desc">Description</label>
            <textarea id="np-desc" className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} />
          </div>
          <div className="field">
            <span className="field__label">Edition</span>
            <span>ArchiMate 4 (C260) — provisional pre-release inventory</span>
            <span className="hint">ArchiMate 3.x models come in through Import file, from an Archi model (.archimate) or exchange XML, and are migrated to ArchiMate 4 with a preview. Authoring in 3.2 is not offered.</span>
          </div>
          <button type="submit" className="btn btn--primary" disabled={!name.trim()}>
            Create project
          </button>
        </form>
        <div className="stack">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="num">Elements</th>
                  <th className="num">Views</th>
                  <th className="num">Rev</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} aria-selected={current?.id === p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      {current?.id === p.id && <span className="badge badge--primary" style={{ marginLeft: 6 }}>open</span>}
                      {p.description && <div className="hint">{p.description}</div>}
                    </td>
                    <td className="num">{p.elementCount}</td>
                    <td className="num">{p.viewCount}</td>
                    <td className="num">{p.revision}</td>
                    <td>{new Date(p.updatedAt).toLocaleString()}</td>
                    <td>
                      <div className="cluster" style={{ gap: 2, flexWrap: 'nowrap' }}>
                        <button type="button" className="btn btn--sm" onClick={async () => (await openProject(p.id)) && navigate('/modeler')}>
                          <FolderOpen size={14} /> Open
                        </button>
                        <button type="button" className="btn btn--sm btn--ghost btn--icon" onClick={() => void duplicate(p.id)} aria-label={`Duplicate ${p.name}`} title="Duplicate">
                          <Copy size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--ghost btn--icon" onClick={() => void backup(p.id)} aria-label={`Export backup of ${p.name}`} title="Export backup (.enterarch.json)">
                          <Download size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--ghost btn--icon" onClick={() => void exportForArchi(p.id)} aria-label={`Export ${p.name} for Archi`} title="Export for Archi: an .archimate file, or exchange XML (ArchiMate 3.2)">
                          <FileOutput size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--ghost btn--icon btn--danger" onClick={() => setConfirmDelete({ id: p.id, name: p.name })} aria-label={`Delete ${p.name}`} title="Delete project">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {projects.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted">
                      No projects stored in this browser yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {current && <History project={current} />}
        </div>
      </div>
      {staged && (
        <StagedImport
          fileName={staged.fileName}
          result={staged.result}
          onCancel={() => setStaged(null)}
          onCommit={async (p) => {
            const runs = staged.result.ok ? staged.result.runs : [];
            setStaged(null);
            await adoptProject(p, runs);
            toast(`Imported “${p.name}”.`, 'success');
            navigate('/modeler');
          }}
        />
      )}
      {archiExport && <ExportForArchi project={archiExport} onClose={() => setArchiExport(null)} />}
      {stagedXml && (
        <ExchangeImport
          fileName={stagedXml.fileName}
          text={stagedXml.text}
          sha256={stagedXml.sha256}
          source={stagedXml.archi ? 'archi' : 'exchange'}
          parsed={stagedXml.archi?.parsed}
          original={stagedXml.archi?.original}
          onCancel={() => setStagedXml(null)}
          onCommit={async (p) => {
            const from = stagedXml.archi ? 'an Archi model' : 'exchange XML';
            setStagedXml(null);
            await adoptProject(p);
            toast(`Imported “${p.name}” from ${from} and migrated it to ArchiMate 4.`, 'success');
            navigate('/modeler');
          }}
        />
      )}
      {confirmDelete && (
        <Dialog
          title="Delete project"
          size="sm"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setConfirmDelete(null)} data-autofocus>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={async () => {
                  await deleteProject(confirmDelete.id);
                  setConfirmDelete(null);
                }}
              >
                Delete permanently
              </button>
            </>
          }
        >
          <p>
            Delete “{confirmDelete.name}”, its revision history and its simulation runs from this browser? This cannot be undone. Export a backup first if you may need it.
          </p>
        </Dialog>
      )}
    </div>
  );
}
