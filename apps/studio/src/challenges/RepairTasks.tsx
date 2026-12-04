import { useMemo } from 'react';
import type { Project, RelationshipTypeId } from '@enterarch/archimate-core';
import type { OverlayMark } from '@enterarch/archimate-renderer';
import { RELATIONSHIP_ORDER, validateProject, type Diagnostic } from '@enterarch/archimate-rules';
import { checkRepair, defaultFixes, describeRelationship, fixLabel, label, type Feedback, type RepairFix } from './check.ts';
import { REPAIR_TASKS, type RepairTask } from './tasks.ts';
import { FixtureFigure, OpenCopyButton, TaskCard, useTaskState, type Report } from './ui.tsx';

export const REPAIR_IDS = REPAIR_TASKS.map((t) => t.id);

export function RepairTasks({ reportFor }: { reportFor: (id: string) => Report }) {
  return (
    <div className="stack">
      {REPAIR_TASKS.map((t, i) => (
        <RepairTaskView key={t.id} task={t} n={i + 1} report={reportFor(t.id)} />
      ))}
    </div>
  );
}

type RepairFeedback = Feedback & { repaired: Project; errors: Diagnostic[] };

function RepairTaskView({ task, n, report }: { task: RepairTask; n: number; report: Report }) {
  const original = useMemo(() => task.build(), [task]);
  const diagnostics = useMemo(() => validateProject(original).filter((d) => d.severity === 'error'), [original]);
  const s = useTaskState<Record<string, RepairFix>, RepairFeedback>(() => defaultFixes(task, original), report);
  const setFix = (rid: string, patch: Partial<RepairFix>) => s.setAnswer({ ...s.answer, [rid]: { ...s.answer[rid], ...patch } });

  const shown = s.feedback?.repaired ?? original;
  const overlay = useMemo(() => {
    const m = new Map<string, OverlayMark>();
    const failing = new Set((s.feedback?.errors ?? diagnostics).flatMap((d) => d.affected));
    for (const pr of task.problems) {
      if (!shown.relationships[pr.relationshipId]) continue;
      m.set(pr.relationshipId, { color: failing.has(pr.relationshipId) ? 'var(--error)' : 'var(--success)' });
    }
    return m;
  }, [s.feedback, diagnostics, task, shown]);

  return (
    <TaskCard
      id={task.id}
      n={n}
      prompt={<p>{task.prompt}</p>}
      canCheck
      onCheck={() => s.check(checkRepair(task, original, s.answer))}
      feedback={s.feedback}
      onReset={s.reset}
    >
      <FixtureFigure
        project={shown}
        overlay={overlay}
        legend={[
          { label: s.feedback ? 'Still an error' : 'Reported by the validator', color: 'var(--error)' },
          ...(s.feedback ? [{ label: 'No longer an error', color: 'var(--success)' }] : []),
        ]}
        caption={s.feedback ? 'Your fixes, applied to a copy of the model. The challenge model itself is unchanged.' : `${original.views[0].name}: the model as reported, before any fix.`}
      />
      <div className="cluster ch-copy">
        <OpenCopyButton build={task.build}>Open the broken model as a project copy</OpenCopyButton>
        <span className="hint">To repair it in the Modeler with the validator. This challenge stays as it is.</span>
      </div>
      <ol className="ch-problems">
        {task.problems.map((pr, i) => {
          const r = original.relationships[pr.relationshipId];
          const d = diagnostics.find((x) => x.affected.includes(pr.relationshipId));
          const fix = s.answer[pr.relationshipId];
          const idp = `${task.id}-p${i + 1}`;
          const preview = fix.remove ? 'The relationship is removed.' : describeRelationship(original, { ...r, type: fix.type, source: fix.reverse ? r.target : r.source, target: fix.reverse ? r.source : r.target });
          return (
            <li key={pr.relationshipId} className="ch-problem">
              <p className="ch-problem__head">
                <strong>Problem {i + 1}:</strong> {describeRelationship(original, r)}
              </p>
              {d && <p className="ch-problem__diag">Validator: {d.message}</p>}
              <p className="ch-problem__intent">Meant to say: {pr.intentText}</p>
              <fieldset className="ch-fieldset ch-fix" disabled={s.locked}>
                <legend>Fix for problem {i + 1}</legend>
                <div className="cluster">
                  <label className="ch-inline-field" htmlFor={`${idp}-type`}>
                    <span className="field__label">Relationship type</span>
                    <select id={`${idp}-type`} className="select select--sm" value={fix.type} disabled={fix.remove} onChange={(e) => setFix(pr.relationshipId, { type: e.target.value as RelationshipTypeId })}>
                      {RELATIONSHIP_ORDER.map((t) => (
                        <option key={t} value={t}>
                          {label(t)}
                          {t === r.type ? ' (current)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={fix.reverse} disabled={fix.remove} onChange={(e) => setFix(pr.relationshipId, { reverse: e.target.checked })} /> Reverse direction
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={fix.remove} onChange={(e) => setFix(pr.relationshipId, { remove: e.target.checked })} /> Remove relationship
                  </label>
                </div>
                <p className="hint ch-fix__preview">
                  {fixLabel(fix, r.type)}. Result: {preview}
                </p>
              </fieldset>
            </li>
          );
        })}
      </ol>
    </TaskCard>
  );
}
