import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CircleCheck, CircleX, FolderOpen, RotateCcw } from 'lucide-react';
import { legacy32TypeFor, typeLabel, type Project } from '@enterarch/archimate-core';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { useStudio } from '../state/store.ts';
import { useNotationTheme } from '../lib/util.ts';
import { LESSONS, isCorrect, type LessonDef, type QuestionDef } from '../learn/lessons.ts';
import { PageHeader } from './common.tsx';

/* Learn (PLAN.md 2.11, STYLE.md 14): a sticky unit index and a readable lesson column. */

const PROGRESS_KEY = 'enterarch.learn.completed';

function useCompleted(): [Set<string>, (id: string) => void] {
  const [done, setDone] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const mark = (id: string) =>
    setDone((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev).add(id);
      try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify([...next]));
      } catch {
        /* progress is a convenience; ignore storage errors */
      }
      return next;
    });
  return [done, mark];
}

export function LearnPage() {
  const { lessonId } = useParams();
  const lesson = LESSONS.find((l) => l.id === lessonId) ?? LESSONS[0];
  const [completed, markCompleted] = useCompleted();
  return (
    <div className="page page--wide">
      <PageHeader
        title="Learn"
        description="Six units, from notation to moving a model into Archi. Each has an explanation, an example you can open as your own copy, an activity checked by EnterArch’s engines, and a debrief."
      />
      <div className="learn-layout">
        <nav className="learn-index card" aria-label="Lessons">
          <ol>
            {LESSONS.map((l) => (
              <li key={l.id}>
                <Link to={`/learn/${l.id}`} className={`learn-index__link${l.id === lesson.id ? ' is-active' : ''}`} aria-current={l.id === lesson.id ? 'page' : undefined}>
                  <span className="unit__num" aria-hidden="true">
                    {completed.has(l.id) ? <CircleCheck size={16} /> : l.unit}
                  </span>
                  <span>
                    <span className="learn-index__title">{l.title}</span>
                    <span className="learn-index__meta">{completed.has(l.id) ? 'Completed' : `Unit ${l.unit}`}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          <p className="hint">
            {completed.size} of {LESSONS.length} completed. Progress is kept in this browser.
          </p>
        </nav>
        <Lesson key={lesson.id} lesson={lesson} onComplete={() => markCompleted(lesson.id)} completed={completed.has(lesson.id)} />
      </div>
    </div>
  );
}

function Lesson({ lesson, onComplete, completed }: { lesson: LessonDef; onComplete: () => void; completed: boolean }) {
  const project = useMemo(() => lesson.example.build(), [lesson]);
  const [facts, setFacts] = useState<{ ok: true; value: unknown } | { ok: false; error: string } | null>(null);
  const [right, setRight] = useState<Set<string>>(new Set());
  const [showDebrief, setShowDebrief] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => lesson.prepare(project))
      .then(
        (value) => live && setFacts({ ok: true, value }),
        (e: unknown) => live && setFacts({ ok: false, error: e instanceof Error ? e.message : String(e) }),
      );
    return () => {
      live = false;
    };
  }, [lesson, project]);
  const allRight = right.size === lesson.questions.length;
  useEffect(() => {
    if (allRight) onComplete();
  }, [allRight, onComplete]);
  const index = LESSONS.indexOf(lesson);
  const prev = LESSONS[index - 1];
  const next = LESSONS[index + 1];

  return (
    <article className="learn-article" aria-labelledby={`lesson-${lesson.id}`}>
      <div className="eyebrow">
        Unit {lesson.unit} of {LESSONS.length}
        {completed ? ' · completed' : ''}
      </div>
      <h2 id={`lesson-${lesson.id}`} className="learn-article__title">
        {lesson.title}
      </h2>
      <p className="prose">{lesson.summary}</p>
      <p className="hint prose">Explanations are EnterArch’s own wording and follow its provisional ArchiMate 4 inventory and rules, which have not been checked against the licensed specification.</p>

      <section className="card learn-section">
        <h3>You will</h3>
        <ul className="compact-list">
          {lesson.objectives.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
      </section>

      <section className="learn-section prose">
        {lesson.sections.map((s) => (
          <div key={s.heading}>
            <h3>{s.heading}</h3>
            {s.paragraphs.map((t) => (
              <p key={t.slice(0, 40)}>{t}</p>
            ))}
          </div>
        ))}
      </section>

      <Example project={project} caption={lesson.example.caption} />

      <section className="card learn-section" aria-labelledby={`activity-${lesson.id}`}>
        <div className="cluster" style={{ justifyContent: 'space-between' }}>
          <h3 id={`activity-${lesson.id}`} style={{ margin: 0 }}>
            Activity
          </h3>
          <span className="badge num" aria-live="polite">
            {right.size} of {lesson.questions.length} correct
          </span>
        </div>
        <p className="hint">Answers are worked out from the example by EnterArch’s rule, analysis, simulation and export code. Try again as often as you like; nothing is saved to your projects.</p>
        {facts === null && <p className="muted">Preparing the activity…</p>}
        {facts && !facts.ok && (
          <div className="callout callout--error" role="alert">
            <CircleX aria-hidden="true" />
            <div>The activity could not be prepared: {facts.error}</div>
          </div>
        )}
        {facts?.ok && (
          <div className="stack">
            {lesson.questions.map((q, i) => (
              <Question
                key={q.id}
                n={i + 1}
                lessonId={lesson.id}
                question={q}
                project={project}
                facts={facts.value}
                onResult={(ok) =>
                  setRight((prevSet) => {
                    const nextSet = new Set(prevSet);
                    if (ok) nextSet.add(q.id);
                    else nextSet.delete(q.id);
                    return nextSet;
                  })
                }
              />
            ))}
          </div>
        )}
      </section>

      <section className="card learn-section" aria-labelledby={`debrief-${lesson.id}`}>
        <h3 id={`debrief-${lesson.id}`}>Debrief</h3>
        {allRight || showDebrief || completed ? (
          <ul className="compact-list">
            {lesson.debrief.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        ) : (
          <p className="hint">
            The debrief opens when every answer is right.{' '}
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setShowDebrief(true)}>
              Show it now
            </button>
          </p>
        )}
      </section>

      <section className="card learn-section learn-archi" aria-labelledby={`archi-${lesson.id}`}>
        <h3 id={`archi-${lesson.id}`}>In Archi (ArchiMate 3.2)</h3>
        <ul className="compact-list">
          {lesson.archi.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </section>

      <section className="learn-section">
        <h3>Practise</h3>
        <div className="cluster">
          {lesson.practise.map((p) => (
            <Link key={p.label} className="btn btn--sm" to={p.to}>
              {p.label}
            </Link>
          ))}
        </div>
        <h3>Sources</h3>
        <ul className="compact-list">
          {lesson.sources.map((s) => (
            <li key={s.title}>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title}
                </a>
              ) : (
                s.title
              )}
              {s.note ? <span className="hint"> — {s.note}</span> : null}
            </li>
          ))}
        </ul>
      </section>

      <nav className="cluster learn-pager" aria-label="Lesson navigation">
        {prev ? (
          <Link className="btn" to={`/learn/${prev.id}`}>
            <ArrowLeft size={16} /> {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link className="btn btn--primary" to={`/learn/${next.id}`}>
            {next.title} <ArrowRight size={16} />
          </Link>
        )}
      </nav>
    </article>
  );
}

function Example({ project, caption }: { project: Project; caption: string }) {
  const theme = useNotationTheme();
  const navigate = useNavigate();
  const adopt = useStudio((s) => s.adoptProject);
  const toast = useStudio((s) => s.toast);
  const view = project.views[0];
  const changes = Object.values(project.elements)
    .map((e) => ({ e, m: legacy32TypeFor(e) }))
    .filter((x) => x.m && x.m.kind !== 'same');
  const name = (id: string) => project.elements[id]?.name ?? id;
  const openCopy = async () => {
    try {
      await adopt(project, [], { asCopy: true });
      navigate('/modeler');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };
  return (
    <section className="card learn-section" aria-labelledby={`example-${project.id}`}>
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <h3 id={`example-${project.id}`} style={{ margin: 0 }}>
          Example: {view.name}
        </h3>
        <button type="button" className="btn btn--sm" onClick={() => void openCopy()}>
          <FolderOpen size={14} /> Open as my copy
        </button>
      </div>
      <p className="hint">{caption} The example passes EnterArch’s validation; opening it creates your own project, so changes never affect the lesson.</p>
      <div className="diagram-frame">
        <ViewDiagram project={project} view={view} theme={theme} naturalSize />
      </div>
      <details style={{ marginTop: 8 }}>
        <summary>The example as text</summary>
        <ul className="compact-list">
          {Object.values(project.elements).map((e) => (
            <li key={e.id}>
              {e.name}: {typeLabel(project.edition, e.type)}
              {e.domainContext ? ` (${e.domainContext})` : ''}
              {e.specialization ? `, specialized as “${e.specialization}”` : ''}
            </li>
          ))}
          {Object.values(project.relationships).map((r) => (
            <li key={r.id}>
              {name(r.source)} — {typeLabel(project.edition, r.type)}
              {r.accessMode ? ` (${r.accessMode})` : ''} → {name(r.target)}
            </li>
          ))}
        </ul>
      </details>
      {changes.length > 0 && (
        <details style={{ marginTop: 4 }}>
          <summary>Names in Archi ({changes.length} differ)</summary>
          <ul className="compact-list">
            {changes.map(({ e, m }) => (
              <li key={e.id}>
                {e.name}: {typeLabel(project.edition, e.type)}
                {e.domainContext ? ` (${e.domainContext})` : ''} → <strong>{m!.name}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Question<F>({ n, lessonId, question, project, facts, onResult }: { n: number; lessonId: string; question: QuestionDef<F>; project: Project; facts: F; onResult: (ok: boolean) => void }) {
  const options = useMemo(() => question.options(project, facts), [question, project, facts]);
  const correct = useMemo(() => question.correct(project, facts), [question, project, facts]);
  const [selected, setSelected] = useState<string[]>([]);
  const [checked, setChecked] = useState<boolean | null>(null);
  const name = `${lessonId}-${question.id}`;
  const toggle = (id: string) => {
    setChecked(null);
    setSelected((s) => (question.multiple ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]));
  };
  const check = () => {
    const ok = isCorrect(selected, correct);
    setChecked(ok);
    onResult(ok);
  };
  const retry = () => {
    setSelected([]);
    setChecked(null);
    onResult(false);
  };
  const missing = correct.filter((c) => !selected.includes(c)).length;
  const extra = selected.filter((s) => !correct.includes(s)).length;
  return (
    <fieldset className="learn-question">
      <legend>
        <span className="muted">Question {n}.</span> {question.prompt}
      </legend>
      <div className={question.multiple ? 'learn-options learn-options--multi' : 'learn-options'} role={question.multiple ? 'group' : 'radiogroup'} aria-label={`Answers to question ${n}`}>
        {options.map((o) => (
          <label key={o.id} className="check chip">
            <input type={question.multiple ? 'checkbox' : 'radio'} name={name} checked={selected.includes(o.id)} onChange={() => toggle(o.id)} disabled={checked === true} />
            {o.label}
          </label>
        ))}
      </div>
      <div className="cluster" style={{ marginTop: 8 }}>
        <button type="button" className="btn btn--sm" onClick={check} disabled={selected.length === 0 || checked !== null}>
          Check answer
        </button>
      </div>
      {checked !== null && (
        <div className={`callout ${checked ? 'callout--success' : 'callout--error'}`} role="status" style={{ marginTop: 8 }}>
          {checked ? <CircleCheck aria-hidden="true" /> : <CircleX aria-hidden="true" />}
          <div>
            {checked ? (
              <strong>Right. </strong>
            ) : (
              <strong>
                Not yet.{' '}
                {question.multiple
                  ? [missing ? `${missing} right answer${missing === 1 ? ' is' : 's are'} missing` : '', extra ? `${extra} selected answer${extra === 1 ? ' does' : 's do'} not belong` : ''].filter(Boolean).join('; ') + '. '
                  : ''}
              </strong>
            )}
            {checked ? question.explain(project, facts) : 'Read the explanation in the lesson again, then try another answer.'}
            {!checked && (
              <div>
                <button type="button" className="btn btn--sm btn--ghost" onClick={retry}>
                  <RotateCcw size={14} /> Try again
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}
