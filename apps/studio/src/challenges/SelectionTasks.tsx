import { TypePreview } from '@enterarch/archimate-renderer';
import { useNotationTheme } from '../lib/util.ts';
import { checkSelection, label } from './check.ts';
import { SELECTION_TASKS, type SelectionTask } from './tasks.ts';
import { TaskCard, useTaskState, type Report } from './ui.tsx';

export const SELECTION_IDS = SELECTION_TASKS.map((t) => t.id);

export function SelectionTasks({ reportFor }: { reportFor: (id: string) => Report }) {
  return (
    <div className="stack">
      {SELECTION_TASKS.map((t, i) => (
        <SelectionTaskView key={t.id} task={t} n={i + 1} report={reportFor(t.id)} />
      ))}
    </div>
  );
}

function SelectionTaskView({ task, n, report }: { task: SelectionTask; n: number; report: Report }) {
  const theme = useNotationTheme();
  const s = useTaskState<string | null>(() => null, report);
  return (
    <TaskCard
      id={task.id}
      n={n}
      prompt={<p>{task.description}</p>}
      canCheck={s.answer !== null}
      onCheck={() => s.check(checkSelection(task, s.answer!))}
      feedback={s.feedback}
      onReset={s.reset}
    >
      <fieldset className="ch-fieldset" disabled={s.locked}>
        <legend>Which element type fits best?</legend>
        <div className="ch-options">
          {task.options.map((o) => (
            <label key={o} className="check ch-option">
              <input type="radio" name={`sel-${task.id}`} value={o} checked={s.answer === o} onChange={() => s.setAnswer(o)} />
              <TypePreview typeId={o} theme={theme} size={28} />
              <span className="ch-option__text">{label(o)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </TaskCard>
  );
}
