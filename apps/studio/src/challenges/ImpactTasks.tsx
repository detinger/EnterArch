import { useMemo } from 'react';
import type { OverlayMark } from '@enterarch/archimate-renderer';
import { IMPACT_POLICY } from '@enterarch/analysis';
import { checkImpactAffected, checkImpactPath, checkImpactWhy, expectedImpact, fmt, impactPath, impactRun, label, nameOf } from './check.ts';
import { IMPACT_MODEL, IMPACT_SCENARIO, IMPACT_TASKS, type ImpactTask } from './tasks.ts';
import { ChoiceList, ElementChecklist, FixtureFigure, OpenCopyButton, TaskCard, useTaskState, type Report } from './ui.tsx';

export const IMPACT_IDS = IMPACT_TASKS.map((t) => t.id);

const SEED_COLOR = 'var(--accent)';
const HIT_COLOR = 'var(--chart-1)';

export function ImpactTasks({ reportFor }: { reportFor: (id: string) => Report }) {
  const { project, run } = impactRun();
  const seeds = IMPACT_SCENARIO.spec.params.seeds;
  const seedOverlay = useMemo(() => new Map<string, OverlayMark>(seeds.map((s) => [s.elementId, { color: SEED_COLOR, label: `fails at ${fmt(s.time)} ${run.timeUnit}` }])), [seeds, run.timeUnit]);
  const delays = Object.entries(IMPACT_SCENARIO.spec.params.delays);
  return (
    <div className="stack">
      <div className="ch-group">
        <h3>The timetable model and its scenario</h3>
        <FixtureFigure project={project} overlay={seedOverlay} legend={[{ label: 'Failed element', color: SEED_COLOR }]} caption={`Scenario: “${IMPACT_SCENARIO.name}”. Run with EnterArch’s impact propagation engine.`} />
        <p>
          The {seeds.map((s) => nameOf(project, s.elementId)).join(', ')} fails at 0 {run.timeUnit}. The impact then travels along the relationships, and each step takes a fixed delay that depends on the relationship type:
        </p>
        <div className="table-wrap ch-narrow-table">
          <table className="table table--compact">
            <caption className="visually-hidden">Delay per relationship type</caption>
            <thead>
              <tr>
                <th scope="col">Relationship</th>
                <th scope="col" className="num">
                  Delay
                </th>
              </tr>
            </thead>
            <tbody>
              {delays.map(([type, d]) => (
                <tr key={type}>
                  <td>{label(type)}</td>
                  <td className="num">{d.kind === 'fixed' ? `${fmt(d.value)} ${run.timeUnit}` : `${fmt(d.min)}–${fmt(d.max)} ${run.timeUnit}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="ch-text">
          <summary>Which relationships carry impact, and in which direction ({IMPACT_POLICY.name})</summary>
          <p className="ch-text__body">{IMPACT_POLICY.description}</p>
        </details>
        <div className="cluster ch-copy">
          <OpenCopyButton build={IMPACT_MODEL} scenarios={[IMPACT_SCENARIO]}>
            Open the model and scenario as a project copy
          </OpenCopyButton>
          <span className="hint">Then run it from the Simulation page and compare with your answers.</span>
        </div>
      </div>
      {IMPACT_TASKS.map((t, i) => (
        <ImpactTaskView key={t.id} task={t} n={i + 1} report={reportFor(t.id)} />
      ))}
    </div>
  );
}

function resultOverlay(ids: string[], pathIds: string[] = []): Map<string, OverlayMark> {
  const { project, run } = impactRun();
  const m = new Map<string, OverlayMark>();
  const row = new Map(run.affected.map((a) => [a.elementId, a]));
  for (const s of IMPACT_SCENARIO.spec.params.seeds) m.set(s.elementId, { color: SEED_COLOR, label: `fails at ${fmt(s.time)} ${run.timeUnit}` });
  for (const id of ids) m.set(id, { color: HIT_COLOR, label: `${fmt(row.get(id)?.firstTime ?? 0)} ${run.timeUnit}` });
  for (let i = 0; i < pathIds.length - 1; i += 1) {
    const rid = row.get(pathIds[i + 1])?.relationshipId;
    if (rid && project.relationships[rid]) m.set(rid, { color: HIT_COLOR });
  }
  return m;
}

function ImpactTaskView({ task, n, report }: { task: ImpactTask; n: number; report: Report }) {
  const { project, run } = impactRun();
  const seedIds = new Set(IMPACT_SCENARIO.spec.params.seeds.map((s) => s.elementId));
  const listIds = project.views[0].nodes.map((nd) => nd.conceptId).filter((id) => !seedIds.has(id));
  const set = useTaskState<string[]>(() => [], report);
  const one = useTaskState<string | null>(() => null, report);
  const correct = (task.kind === 'affected' ? set.feedback : one.feedback)?.outcome === 'correct';
  const after = useMemo(() => {
    if (!correct) return null;
    if (task.kind === 'affected') {
      return <FixtureFigure project={project} overlay={resultOverlay(expectedImpact(task))} legend={[{ label: 'Failed', color: SEED_COLOR }, { label: 'Affected (first arrival)', color: HIT_COLOR }]} caption="The engine run: each affected element with the time the impact first arrives." />;
    }
    if (task.kind === 'path') {
      const path = impactPath(run, task.targetId);
      return <FixtureFigure project={project} overlay={resultOverlay(path.slice(1), path)} dim legend={[{ label: 'Failed', color: SEED_COLOR }, { label: 'Path of first arrival', color: HIT_COLOR }]} caption="The path the impact takes first, with arrival times." />;
    }
    return null;
  }, [correct, task, project, run]);

  if (task.kind === 'affected') {
    return (
      <TaskCard id={task.id} n={n} prompt={<p>{task.prompt}</p>} canCheck={set.answer.length > 0} onCheck={() => set.check(checkImpactAffected(task, set.answer))} feedback={set.feedback} onReset={set.reset} after={after}>
        <ElementChecklist project={project} ids={listIds} selected={set.answer} onChange={set.setAnswer} disabled={set.locked} legend={task.within !== undefined ? `Affected within ${fmt(task.within)} ${run.timeUnit} (select all that apply)` : 'Affected elements (select all that apply)'} name={`impact-${task.id}`} />
      </TaskCard>
    );
  }
  const options =
    task.kind === 'path'
      ? task.options.map((o) => ({ id: o.id, text: o.path.map((id) => project.elements[id]?.name ?? id).join(' → ') }))
      : task.options.map((o) => ({ id: o.id, text: o.text }));
  const check = () => one.check(task.kind === 'path' ? checkImpactPath(task, one.answer!) : checkImpactWhy(task, one.answer!));
  return (
    <TaskCard id={task.id} n={n} prompt={<p>{task.prompt}</p>} canCheck={one.answer !== null} onCheck={check} feedback={one.feedback} onReset={one.reset} after={after}>
      <ChoiceList name={`impact-${task.id}`} legend={task.kind === 'path' ? 'Path of first arrival' : 'Reason'} options={options} value={one.answer} onChange={one.setAnswer} disabled={one.locked} />
    </TaskCard>
  );
}
