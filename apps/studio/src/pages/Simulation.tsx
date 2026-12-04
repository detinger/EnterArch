import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CircleAlert, Play, Save, Square } from 'lucide-react';
import { createId, snapshotHash, type Project, type Scenario, type SimulationMode } from '@enterarch/archimate-core';
import { ENGINE_VERSIONS, MODE_LABELS, defaultScenario, validateScenario, type RunRecord, type ScenarioSpec } from '@enterarch/simulation';
import { useStudio } from '../state/store.ts';
import { NeedsProject, PageHeader } from './common.tsx';
import type { WorkerDone, WorkerFailed, WorkerProgress } from '../workers/simulation.worker.ts';
import { runHeadline } from './results/summary.ts';
import { ImpactForm } from './simulation/ImpactForm.tsx';
import { BehaviourForm } from './simulation/BehaviourForm.tsx';
import { MigrationForm } from './simulation/MigrationForm.tsx';
import { RiskForm } from './simulation/RiskForm.tsx';
import { CapacityForm } from './simulation/CapacityForm.tsx';

const MODES = Object.keys(MODE_LABELS) as SimulationMode[];

const MODE_DESCRIPTIONS: Record<SimulationMode, string> = {
  'impact-propagation': 'How a disruption spreads through dependencies over time: a deterministic discrete-event run.',
  behaviour: 'An ordered event trace over triggering and flow relationships, with explicit split and join rules.',
  migration: 'Schedules work packages, checks dependencies and reports when each plateau is reached.',
  'monte-carlo-risk': 'Samples risk events many times and reports the loss distribution, exceedance and convergence.',
  capacity: 'Queues requests through a chain of stations and reports utilisation, backlog and latency.',
};

export function SimulationPage() {
  return <NeedsProject>{(p) => <Simulation project={p} />}</NeedsProject>;
}

type Built = { spec: ScenarioSpec } | { error: string };

function build(mode: SimulationMode, project: Project, selection: string[]): Built {
  try {
    return { spec: defaultScenario(mode, project, selection) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

const fromScenario = (s: Scenario): Built => ({ spec: { mode: s.type, params: s.parameters } as unknown as ScenarioSpec });

function Simulation({ project }: { project: Project }) {
  const commit = useStudio((s) => s.commit);
  const addRun = useStudio((s) => s.addRun);
  const toast = useStudio((s) => s.toast);
  const selection = useStudio((s) => s.selection.conceptIds);
  const navigate = useNavigate();
  const [scenarioId, setScenarioId] = useState<string>(project.scenarios[0]?.id ?? '');
  const existing = project.scenarios.find((s) => s.id === scenarioId);
  const [name, setName] = useState(existing?.name ?? 'New scenario');
  const [built, setBuilt] = useState<Built>(() => (existing ? fromScenario(existing) : build('impact-propagation', project, selection)));
  const [mode, setMode] = useState<SimulationMode>(existing?.type ?? 'impact-propagation');
  const [status, setStatus] = useState<{ state: 'idle' | 'running' | 'done' | 'cancelled' | 'failed'; processed: number; total?: number; time?: number; runId?: string; message?: string }>({ state: 'idle', processed: 0 });
  const worker = useRef<Worker | null>(null);
  const spec = 'spec' in built ? built.spec : null;
  const problems = useMemo(() => {
    if (!spec) return [];
    try {
      return validateScenario(project, spec);
    } catch (e) {
      return [e instanceof Error ? e.message : String(e)];
    }
  }, [project, spec]);

  useEffect(() => {
    const s = project.scenarios.find((x) => x.id === scenarioId);
    if (s) {
      setName(s.name);
      setMode(s.type);
      setBuilt(fromScenario(s));
    }
  }, [scenarioId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => worker.current?.terminate(), []);

  const changeMode = (m: SimulationMode) => {
    setMode(m);
    if (existing && existing.type === m) setBuilt(fromScenario(existing));
    else setBuilt(build(m, project, selection));
  };
  const setParams = (params: ScenarioSpec['params']) => spec && setBuilt({ spec: { mode: spec.mode, params } as ScenarioSpec });

  const saveScenario = () => {
    if (!spec) return;
    // A saved scenario keeps its mode; switching mode on a saved scenario saves a new one.
    const id = existing && existing.type === spec.mode ? existing.id : createId('scn');
    commit('Save scenario', (p) => ({
      ...p,
      scenarios: [
        ...p.scenarios.filter((s) => s.id !== id),
        { id, name: name.trim() || 'Scenario', type: spec.mode, parameters: spec.params as unknown as Record<string, unknown>, createdAt: existing?.id === id ? existing.createdAt : new Date().toISOString() },
      ],
    }));
    setScenarioId(id);
    toast('Scenario saved as a parameter overlay. It is stored outside the semantic graph.', 'success');
  };

  const run = async () => {
    if (!spec) return;
    worker.current?.terminate();
    const w = new Worker(new URL('../workers/simulation.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setStatus({ state: 'running', processed: 0 });
    const modelHash = await snapshotHash(project);
    w.onmessage = async (e: MessageEvent<WorkerProgress | WorkerDone | WorkerFailed>) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        setStatus((s) => ({ ...s, processed: msg.processed, total: msg.total, time: msg.time }));
        return;
      }
      w.terminate();
      worker.current = null;
      if (msg.type === 'failed') {
        setStatus({ state: 'failed', processed: 0, message: msg.message });
        return;
      }
      const r: RunRecord = msg.run;
      await addRun(r as unknown as { id: string; projectId: string });
      setStatus({ state: r.status === 'completed' ? 'done' : r.status === 'cancelled' ? 'cancelled' : 'failed', processed: 0, runId: r.id, message: r.failure ?? runHeadline(r) });
    };
    w.onerror = (err) => {
      setStatus({ state: 'failed', processed: 0, message: err.message });
      w.terminate();
    };
    w.postMessage({ type: 'start', project, spec, scenarioName: name, modelHash });
  };

  const pct = status.total ? Math.min(100, (status.processed / status.total) * 100) : null;
  const unitWord = mode === 'monte-carlo-risk' ? 'samples' : 'events';

  return (
    <div className="page page--wide">
      <PageHeader
        title="Simulation"
        description="Every run uses an immutable snapshot of the model. All assumptions below are stored in the run record."
        actions={
          <Link className="btn" to="/results">
            View results
          </Link>
        }
      />
      <div className="card run-header" style={{ marginBottom: 16 }}>
        <div className="provenance">
          <div>
            <span>Model revision</span>
            <span className="num">{project.revision}</span>
          </div>
          <div>
            <span>Scenario</span>
            {name}
          </div>
          <div>
            <span>Engine</span>
            <code>{ENGINE_VERSIONS[mode]}</code>
          </div>
          <div>
            <span>Status</span>
            <span className={`badge${status.state === 'running' ? ' badge--accent' : status.state === 'done' ? ' badge--success' : status.state === 'failed' ? ' badge--error' : ''}`}>
              {status.state === 'idle' ? 'Ready' : status.state === 'running' ? 'Running' : status.state === 'done' ? 'Completed' : status.state === 'cancelled' ? 'Cancelled' : 'Failed'}
            </span>
          </div>
        </div>
        {status.state === 'running' && (
          <div className="cluster" style={{ marginTop: 10 }}>
            <div className="progress" style={{ flex: 1 }} role="progressbar" aria-valuemin={0} aria-valuemax={status.total} aria-valuenow={status.total ? status.processed : undefined} aria-label={`${unitWord} processed`}>
              <div className={`progress__fill${pct === null ? ' progress__fill--indeterminate' : ''}`} style={{ width: pct === null ? '30%' : `${pct}%` }} />
            </div>
            <span className="num subtle">
              {status.processed.toLocaleString()} {unitWord}
              {status.time !== undefined && mode !== 'monte-carlo-risk' ? ` · t = ${status.time}` : ''}
            </span>
            <button type="button" className="btn btn--sm btn--danger" onClick={() => worker.current?.postMessage({ type: 'cancel' })}>
              <Square size={14} /> Cancel
            </button>
          </div>
        )}
        {status.state !== 'idle' && status.state !== 'running' && (
          <div className="cluster" style={{ marginTop: 10 }} role="status">
            <span>{status.state === 'failed' ? `Run failed: ${status.message ?? 'unknown error'}` : `Run ${status.state}: ${status.message ?? ''}.`}</span>
            {status.runId && (
              <button type="button" className="btn btn--sm btn--primary" onClick={() => navigate(`/results/${status.runId}`)}>
                Open result
              </button>
            )}
          </div>
        )}
      </div>

      <div className="split">
        <div className="stack">
          <div className="card">
            <div className="field">
              <label htmlFor="sim-scn">Scenario</label>
              <select id="sim-scn" className="select" value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
                <option value="">New (unsaved)</option>
                {project.scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {MODE_LABELS[s.type]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sim-name">Name</label>
              <input id="sim-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="sim-mode">Mode</label>
              <select id="sim-mode" className="select" value={mode} onChange={(e) => changeMode(e.target.value as SimulationMode)}>
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABELS[m]}
                  </option>
                ))}
              </select>
              <span className="hint">{MODE_DESCRIPTIONS[mode]}</span>
            </div>
          </div>
          {problems.length > 0 && (
            <div className="callout callout--error" role="alert">
              <CircleAlert aria-hidden="true" />
              <div>
                <strong>Fix before running:</strong>
                <ul className="compact-list">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            </div>
          )}
          <div className="cluster">
            <button type="button" className="btn btn--accent" disabled={!spec || problems.length > 0 || status.state === 'running'} onClick={() => void run()}>
              <Play size={16} /> Run simulation
            </button>
            <button type="button" className="btn" disabled={!spec} onClick={saveScenario}>
              <Save size={16} /> Save scenario
            </button>
          </div>
        </div>

        <div className="stack">
          {'error' in built && (
            <div className="callout callout--error" role="alert">
              <CircleAlert aria-hidden="true" />
              <div>
                {MODE_LABELS[mode]} is not available in this build: {built.error}
              </div>
            </div>
          )}
          {spec?.mode === 'impact-propagation' && <ImpactForm project={project} params={spec.params} onChange={setParams} />}
          {spec?.mode === 'behaviour' && <BehaviourForm project={project} params={spec.params} onChange={setParams} />}
          {spec?.mode === 'migration' && <MigrationForm project={project} params={spec.params} onChange={setParams} />}
          {spec?.mode === 'monte-carlo-risk' && <RiskForm project={project} params={spec.params} onChange={setParams} />}
          {spec?.mode === 'capacity' && <CapacityForm project={project} params={spec.params} onChange={setParams} />}
        </div>
      </div>
    </div>
  );
}
