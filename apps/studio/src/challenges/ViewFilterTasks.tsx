import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { instantiate, materializeView, OFFICIAL_VIEWPOINTS_NOTE } from '@enterarch/archimate-views';
import { checkViewFilter, viewModel, viewQuery } from './check.ts';
import { VIEW_MODEL, VIEW_TASKS, type ViewFilterTask } from './tasks.ts';
import { ElementChecklist, FixtureFigure, OpenCopyButton, TaskCard, useTaskState, type Report } from './ui.tsx';

export const VIEW_IDS = VIEW_TASKS.map((t) => t.id);

export function ViewFilterTasks({ reportFor }: { reportFor: (id: string) => Report }) {
  const project = viewModel();
  return (
    <div className="stack">
      <div className="callout" role="note">
        <Info aria-hidden="true" />
        <div>
          These are <strong>EnterArch-generated views</strong> from EnterArch’s own view catalogue, not the C260 viewpoints. {OFFICIAL_VIEWPOINTS_NOTE.split('. ')[0]}. In Archi you set an ArchiMate 3.2 viewpoint on a view; the skill practised here, filtering one model for one stakeholder’s concern, carries over.
        </div>
      </div>
      <div className="ch-group">
        <h3>The library model</h3>
        <FixtureFigure project={project} caption="One model for all four tasks: lending books at a university library, from the member down to the server." />
        <div className="cluster ch-copy">
          <OpenCopyButton build={VIEW_MODEL}>Open the library model as a project copy</OpenCopyButton>
          <span className="hint">Then compare with the generated views on the Views page.</span>
        </div>
      </div>
      {VIEW_TASKS.map((t, i) => (
        <ViewFilterTaskView key={t.id} task={t} n={i + 1} report={reportFor(t.id)} />
      ))}
    </div>
  );
}

function ViewFilterTaskView({ task, n, report }: { task: ViewFilterTask; n: number; report: Report }) {
  const project = viewModel();
  const { entry } = viewQuery(task);
  const s = useTaskState<string[]>(() => [], report);
  const ids = project.views[0].nodes.map((nd) => nd.conceptId);
  const generated = useMemo(() => {
    if (s.feedback?.outcome !== 'correct') return null;
    const { query, layout } = instantiate(entry);
    const { view } = materializeView(project, { name: `${entry.name} (generated)`, query, layout, catalogueId: entry.id }, `gen-${task.id}`);
    return { ...project, views: [view] };
  }, [s.feedback, entry, project, task.id]);
  return (
    <TaskCard
      id={task.id}
      n={n}
      title={task.stakeholder}
      prompt={
        <>
          <p>
            <strong>{task.stakeholder}:</strong> “{task.concern}”
          </p>
          <p>
            EnterArch’s generated view <strong>{entry.name}</strong> answers this. {entry.purpose}
          </p>
          {entry.note && <p className="hint">How EnterArch builds it: {entry.note}</p>}
        </>
      }
      canCheck={s.answer.length > 0}
      onCheck={() => s.check(checkViewFilter(task, s.answer))}
      feedback={s.feedback}
      onReset={s.reset}
      after={generated && <FixtureFigure project={generated} caption={`The “${entry.name}” view EnterArch generates from this model.`} />}
    >
      <ElementChecklist project={project} ids={ids} selected={s.answer} onChange={s.setAnswer} disabled={s.locked} legend={`Elements that belong in the “${entry.name}” view (select all that apply)`} name={`view-${task.id}`} />
    </TaskCard>
  );
}
