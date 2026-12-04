import { useRef, useState } from 'react';
import type { RelationshipTypeId } from '@enterarch/archimate-core';
import { RELATIONSHIP_ORDER } from '@enterarch/archimate-rules';
import { TypePreview } from '@enterarch/archimate-renderer';
import { useNotationTheme } from '../lib/util.ts';
import { archiName, checkConnectMulti, checkRelationshipChoice, label } from './check.ts';
import { CONNECT_MULTI_TASKS, CONNECT_TASKS, type ConnectMultiTask, type ConnectTask } from './tasks.ts';
import { FeedbackPanel, TaskCard, useTaskState, type Report } from './ui.tsx';

export const CONNECT_IDS = [...CONNECT_TASKS.map((t) => t.id), ...CONNECT_MULTI_TASKS.map((t) => t.id)];

export function ConnectTasks({ reportFor }: { reportFor: (id: string) => Report }) {
  return (
    <div className="stack">
      <div className="ch-group">
        <h3>Choose a relationship</h3>
        <p className="muted">Pick the relationship that expresses each statement, drawn from the first element to the second. Feedback follows each choice; where two relationships both say it, either is accepted.</p>
        <div className="stack">
          {CONNECT_TASKS.map((t, i) => (
            <ConnectChoiceTask key={t.id} task={t} n={i + 1} report={reportFor(t.id)} />
          ))}
        </div>
      </div>
      <div className="ch-group">
        <h3>Which ends, which relationships?</h3>
        <p className="muted">Several answers are right in each task. Select all of them: the rule engine decides what is permitted, the statement decides what fits.</p>
        <div className="stack">
          {CONNECT_MULTI_TASKS.map((t, i) => (
            <ConnectMultiTaskView key={t.id} task={t} n={CONNECT_TASKS.length + i + 1} report={reportFor(t.id)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Ends({ source, target, relationship }: { source: string; target?: string; relationship?: RelationshipTypeId }) {
  const theme = useNotationTheme();
  return (
    <div className="ch-ends">
      <div className="cluster">
        <TypePreview typeId={source} theme={theme} size={36} />
        <span>{label(source)}</span>
        <span aria-hidden="true">→</span>
        {relationship && <span className="badge badge--primary">{label(relationship)}</span>}
        {relationship && <span aria-hidden="true">→</span>}
        {target ? (
          <>
            <TypePreview typeId={target} theme={theme} size={36} />
            <span>{label(target)}</span>
          </>
        ) : (
          <span className="muted">?</span>
        )}
      </div>
      <p className="hint">
        In Archi (3.2): {archiName(source)}
        {target ? ` → ${archiName(target)}` : ''}
      </p>
    </div>
  );
}

/**
 * The original "Choose a relationship" challenge, kept as it was: feedback follows each choice
 * (no Check step, nothing locked), inside a group named after the task.
 */
function ConnectChoiceTask({ task, n, report }: { task: ConnectTask; n: number; report: Report }) {
  const ref = useRef<HTMLFieldSetElement>(null);
  const [answer, setAnswer] = useState<RelationshipTypeId | null>(null);
  const feedback = answer ? checkRelationshipChoice(task, answer) : null;
  const choose = (r: RelationshipTypeId) => {
    setAnswer(r);
    report(checkRelationshipChoice(task, r).outcome === 'correct');
  };
  const reset = () => {
    setAnswer(null);
    report(null);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLInputElement>('input')?.focus());
  };
  return (
    <fieldset ref={ref} className="ch-task ch-task--group" data-task={`connect-${task.id}`}>
      <legend className="ch-task__legend">
        <h4 className="ch-task__title">Task {n}</h4>
      </legend>
      <div className="ch-task__prompt">
        <p>{task.prompt}</p>
      </div>
      <Ends source={task.source} target={task.target} />
      <div className="cluster" role="radiogroup" aria-label={`Relationship for task ${n}, from ${label(task.source)} to ${label(task.target)}`}>
        {RELATIONSHIP_ORDER.map((r) => (
          <label key={r} className="check chip ch-chip">
            <input type="radio" name={`task-${task.id}`} value={r} checked={answer === r} onChange={() => choose(r)} /> {label(r)}
          </label>
        ))}
      </div>
      <FeedbackPanel feedback={feedback} onReset={reset} taskName={`Task ${n}`} moveFocus={false} />
    </fieldset>
  );
}

function ConnectMultiTaskView({ task, n, report }: { task: ConnectMultiTask; n: number; report: Report }) {
  const theme = useNotationTheme();
  const s = useTaskState<string[]>(() => [], report);
  const chosen = new Set(s.answer);
  const toggle = (c: string) => s.setAnswer(chosen.has(c) ? s.answer.filter((x) => x !== c) : [...s.answer, c]);
  const legend =
    task.kind === 'from'
      ? `Permitted targets of ${label(task.relationship)} from ${label(task.source)}`
      : task.kind === 'to'
        ? `Permitted sources of ${label(task.relationship)} to ${label(task.target)}`
        : `Relationships from ${label(task.source)} to ${label(task.target)} that fit`;
  return (
    <TaskCard
      id={`connect-${task.id}`}
      n={n}
      level={4}
      prompt={<p>{task.prompt}</p>}
      canCheck={s.answer.length > 0}
      onCheck={() => s.check(checkConnectMulti(task, s.answer))}
      feedback={s.feedback}
      onReset={s.reset}
    >
      {task.kind === 'from' && <Ends source={task.source} relationship={task.relationship} />}
      {task.kind === 'to' && (
        <div className="ch-ends">
          <div className="cluster">
            <span className="muted">?</span>
            <span aria-hidden="true">→</span>
            <span className="badge badge--primary">{label(task.relationship)}</span>
            <span aria-hidden="true">→</span>
            <TypePreview typeId={task.target} theme={theme} size={36} />
            <span>{label(task.target)}</span>
          </div>
          <p className="hint">In Archi (3.2): {archiName(task.target)}</p>
        </div>
      )}
      {task.kind === 'statement' && <Ends source={task.source} target={task.target} />}
      <fieldset className="ch-fieldset" disabled={s.locked}>
        <legend>{legend} (select all that apply)</legend>
        <div className="ch-options">
          {task.candidates.map((c) => (
            <label key={c} className="check ch-option">
              <input type="checkbox" name={`multi-${task.id}`} value={c} checked={chosen.has(c)} onChange={() => toggle(c)} />
              {task.kind !== 'statement' && <TypePreview typeId={c} theme={theme} size={28} />}
              <span className="ch-option__text">{label(c)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </TaskCard>
  );
}
