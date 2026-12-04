import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleCheck, CircleX, FolderOpen, RotateCcw, TriangleAlert } from 'lucide-react';
import { elementType, type Project } from '@enterarch/archimate-core';
import { ViewDiagram, type OverlayMark } from '@enterarch/archimate-renderer';
import type { ScenarioSpec } from '@enterarch/simulation';
import { revealInMain, useNotationTheme } from '../lib/util.ts';
import { useStudio } from '../state/store.ts';
import { archiName, describeRelationship, label, type Feedback, type FeedbackItem } from './check.ts';
import { asProjectScenarios } from './fixtures.ts';

/** Reports a task's outcome to the page's progress count (null = not answered / reset). */
export type Report = (correct: boolean | null) => void;

/**
 * Per-task state: the answer, and the feedback once checked. Checking locks the answer until
 * "Try again", which resets only this task (no project is ever touched).
 */
export function useTaskState<A, F extends Feedback = Feedback>(initial: () => A, report: Report) {
  const [answer, setAnswer] = useState<A>(initial);
  const [feedback, setFeedback] = useState<F | null>(null);
  const check = (fb: F) => {
    setFeedback(fb);
    report(fb.outcome === 'correct');
  };
  const reset = () => {
    setAnswer(initial());
    setFeedback(null);
    report(null);
  };
  return { answer, setAnswer, feedback, check, reset, locked: feedback !== null };
}

const OUTCOME: Record<Feedback['outcome'], { cls: string; Icon: typeof CircleCheck }> = {
  correct: { cls: 'callout--success', Icon: CircleCheck },
  partial: { cls: 'callout--warning', Icon: TriangleAlert },
  incorrect: { cls: 'callout--error', Icon: CircleX },
};

const ITEM: Record<FeedbackItem['kind'], { text: string; cls: string }> = {
  ok: { text: 'Right', cls: 'badge--success' },
  missing: { text: 'Missing', cls: 'badge--warning' },
  extra: { text: 'Extra', cls: 'badge--error' },
  error: { text: 'Not permitted', cls: 'badge--error' },
  note: { text: 'Note', cls: 'badge--primary' },
};

/** Feedback in the shared callout treatments, announced through role="status". */
export function FeedbackPanel({
  feedback,
  onReset,
  taskName,
  children,
  moveFocus = true,
}: {
  feedback: Feedback | null;
  onReset: () => void;
  taskName: string;
  children?: ReactNode;
  /** Move focus to "Try again" when feedback appears (off where feedback follows each choice). */
  moveFocus?: boolean;
}) {
  const retry = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!feedback || !moveFocus) return;
    // Keyboard users land on the next action; the callout itself is announced by role="status".
    retry.current?.focus({ preventScroll: true });
    revealInMain(box.current, 'nearest');
  }, [feedback, moveFocus]);
  const o = feedback ? OUTCOME[feedback.outcome] : null;
  return (
    <div role="status" aria-live="polite" className="ch-feedback">
      {feedback && o && (
        <div ref={box} className={`callout ${o.cls}`}>
          <o.Icon aria-hidden="true" />
          <div className="ch-feedback__body">
            <p className="ch-feedback__title">
              <strong>{feedback.title}</strong>
            </p>
            {feedback.message && <p>{feedback.message}</p>}
            {feedback.items && feedback.items.length > 0 && (
              <ul className="ch-feedback__items">
                {feedback.items.map((it, i) => (
                  <li key={i}>
                    <span className={`badge ${ITEM[it.kind].cls}`}>{ITEM[it.kind].text}</span>
                    <span>{it.text}</span>
                  </li>
                ))}
              </ul>
            )}
            {feedback.repair && (
              <p>
                <strong>What to do next:</strong> {feedback.repair}
              </p>
            )}
            {children}
            <button ref={retry} type="button" className="btn btn--sm" onClick={onReset} aria-label={`${feedback.outcome === 'correct' ? 'Reset' : 'Try again'}: ${taskName}`}>
              <RotateCcw size={14} aria-hidden="true" /> {feedback.outcome === 'correct' ? 'Reset' : 'Try again'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** One task: heading, prompt, answer controls, Check, and feedback. */
export function TaskCard({
  id,
  n,
  title,
  level = 3,
  prompt,
  children,
  canCheck,
  onCheck,
  feedback,
  onReset,
  after,
}: {
  id: string;
  n: number;
  title?: string;
  level?: 3 | 4;
  prompt?: ReactNode;
  children: ReactNode;
  canCheck: boolean;
  onCheck: () => void;
  feedback: Feedback | null;
  onReset: () => void;
  /** Extra content inside the feedback callout (e.g. a result diagram). */
  after?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const H = level === 3 ? 'h3' : 'h4';
  const name = `Task ${n}${title ? `, ${title}` : ''}`;
  const reset = useCallback(() => {
    onReset();
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled)')?.focus());
  }, [onReset]);
  return (
    <article ref={ref} className="ch-task" aria-labelledby={`${id}-title`} data-task={id}>
      <H id={`${id}-title`} className="ch-task__title">
        Task {n}
        {title ? <span className="ch-task__subtitle"> · {title}</span> : null}
      </H>
      {prompt && <div className="ch-task__prompt">{prompt}</div>}
      {children}
      <div className="cluster ch-task__actions">
        <button type="button" className="btn btn--primary btn--sm" onClick={onCheck} disabled={!canCheck || feedback !== null}>
          Check answer
        </button>
        {!canCheck && feedback === null && <span className="hint">Choose an answer first.</span>}
      </div>
      <FeedbackPanel feedback={feedback} onReset={reset} taskName={name}>
        {after}
      </FeedbackPanel>
    </article>
  );
}

/** A small read-only diagram with a text equivalent (elements and relationships). */
export function FixtureFigure({
  project,
  overlay,
  legend,
  caption,
  dim,
  textOpen,
}: {
  project: Project;
  overlay?: ReadonlyMap<string, OverlayMark>;
  legend?: { label: string; color: string }[];
  caption: ReactNode;
  dim?: boolean;
  textOpen?: boolean;
}) {
  const theme = useNotationTheme();
  const view = project.views[0];
  return (
    <figure className="ch-figure">
      <div className="diagram-frame ch-figure__frame">
        <ViewDiagram project={project} view={view} theme={theme} overlay={overlay} dimUnhighlighted={dim} naturalSize />
      </div>
      {legend && legend.length > 0 && (
        <div className="legend ch-figure__legend">
          {legend.map((l) => (
            <span key={l.label}>
              <span className="legend__swatch" style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
          <span>Highlights are challenge output, not ArchiMate notation.</span>
        </div>
      )}
      <figcaption className="hint">{caption}</figcaption>
      <details className="ch-text" open={textOpen}>
        <summary>Diagram as text</summary>
        <ModelText project={project} />
      </details>
    </figure>
  );
}

export function ModelText({ project }: { project: Project }) {
  const view = project.views[0];
  const elements = view.nodes.map((n) => project.elements[n.conceptId]).filter(Boolean);
  const relationships = view.connections.map((c) => project.relationships[c.relationshipId]).filter(Boolean);
  return (
    <div className="ch-text__body">
      <p className="ch-text__heading">Elements</p>
      <ul className="compact-list">
        {elements.map((e) => (
          <li key={e.id}>
            {e.name} — {label(e.type)}
            {elementType('archimate-4', e.type) ? <span className="hint"> (in Archi: {archiName(e.type, e.domainContext)})</span> : null}
          </li>
        ))}
      </ul>
      <p className="ch-text__heading">Relationships</p>
      <ul className="compact-list">
        {relationships.map((r) => (
          <li key={r.id}>{describeRelationship(project, r)}</li>
        ))}
      </ul>
    </div>
  );
}

/** Element checklist (real checkboxes with labels). */
export function ElementChecklist({
  project,
  ids,
  selected,
  onChange,
  disabled,
  legend,
  name,
}: {
  project: Project;
  ids: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  legend: string;
  name: string;
}) {
  const set = new Set(selected);
  const toggle = (id: string) => onChange(set.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <fieldset className="ch-fieldset" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="ch-options">
        {ids.map((id) => {
          const e = project.elements[id];
          return (
            <label key={id} className="check ch-option">
              <input type="checkbox" name={name} value={id} checked={set.has(id)} onChange={() => toggle(id)} aria-label={`${e.name}, ${label(e.type)}`} />
              <span className="ch-option__text">
                <span>{e.name}</span>
                <span className="hint">{label(e.type)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Single choice among text options (real radios with labels). */
export function ChoiceList({ name, legend, options, value, onChange, disabled }: { name: string; legend: string; options: { id: string; text: ReactNode }[]; value: string | null; onChange: (id: string) => void; disabled: boolean }) {
  return (
    <fieldset className="ch-fieldset" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="ch-choices">
        {options.map((o) => (
          <label key={o.id} className="check ch-option ch-option--wide">
            <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
            <span className="ch-option__text">{o.text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Open an independent copy of a challenge model (with scenarios) as a new project; the fixture never changes. */
export function OpenCopyButton({ build, scenarios, children = 'Open as a project copy' }: { build: () => Project; scenarios?: { name: string; spec: ScenarioSpec }[]; children?: ReactNode }) {
  const navigate = useNavigate();
  const toast = useStudio((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      let p = build();
      if (scenarios?.length) p = { ...p, scenarios: asProjectScenarios(p, scenarios) };
      await useStudio.getState().adoptProject(p);
      toast(`Opened “${p.name}” as a new project. The challenge itself is unchanged.`, 'success');
      navigate('/modeler');
    } catch (e) {
      toast(`The copy could not be opened: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="btn btn--sm btn--ghost" onClick={open} disabled={busy}>
      <FolderOpen size={14} aria-hidden="true" /> {children}
    </button>
  );
}
