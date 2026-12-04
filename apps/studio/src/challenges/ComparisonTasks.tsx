import { checkComparison, comparisonRows, comparisonRuns } from './check.ts';
import { COMPARISONS, COMPARISON_TASKS, type ComparisonDef, type ComparisonTask } from './tasks.ts';
import { ChoiceList, FixtureFigure, OpenCopyButton, TaskCard, useTaskState, type Report } from './ui.tsx';

export const COMPARISON_IDS = COMPARISON_TASKS.map((t) => t.id);

export function ComparisonTasks({ reportFor }: { reportFor: (id: string) => Report }) {
  let n = 0;
  return (
    <div className="stack">
      {COMPARISONS.map((def) => (
        <div key={def.id} className="ch-group stack" data-comparison={def.id}>
          <ComparisonSetup def={def} />
          {COMPARISON_TASKS.filter((t) => t.comparisonId === def.id).map((t) => {
            n += 1;
            return <ComparisonTaskView key={t.id} task={t} n={n} report={reportFor(t.id)} />;
          })}
        </div>
      ))}
    </div>
  );
}

function ComparisonSetup({ def }: { def: ComparisonDef }) {
  const { project, a } = comparisonRuns(def);
  const rows = comparisonRows(def);
  const engine = a.engineVersion;
  return (
    <div>
      <h3>{def.title}</h3>
      <FixtureFigure project={project} caption={`${project.views[0].name}. Both runs use this model.`} />
      <p>{def.change}</p>
      <div className="table-wrap">
        <table className="table table--compact">
          <caption className="ch-caption">
            {def.a.label}: {def.a.name} · {def.b.label}: {def.b.name}
          </caption>
          <thead>
            <tr>
              <th scope="col">Result</th>
              <th scope="col" className="num">
                {def.a.label}
              </th>
              <th scope="col" className="num">
                {def.b.label}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="ch-row-head">
                  {r.label}
                </th>
                <td className="num">{r.a}</td>
                <td className="num">{r.b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Computed in your browser with {engine}, seed {a.seed}. Synthetic figures for practice, not benchmarks.
      </p>
      <div className="cluster ch-copy">
        <OpenCopyButton build={def.build} scenarios={[def.a, def.b]}>
          Open the model and both scenarios as a project copy
        </OpenCopyButton>
      </div>
    </div>
  );
}

function ComparisonTaskView({ task, n, report }: { task: ComparisonTask; n: number; report: Report }) {
  const s = useTaskState<string | null>(() => null, report);
  return (
    <TaskCard id={task.id} n={n} level={4} prompt={<p>{task.prompt}</p>} canCheck={s.answer !== null} onCheck={() => s.check(checkComparison(task, s.answer!))} feedback={s.feedback} onReset={s.reset}>
      <ChoiceList name={`cmp-${task.id}`} legend="Which statement is true?" options={task.options.map((o) => ({ id: o.id, text: o.text }))} value={s.answer} onChange={s.setAnswer} disabled={s.locked} />
    </TaskCard>
  );
}
