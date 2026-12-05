import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { RULES_PACKAGE } from '@enterarch/archimate-rules';
import { PageHeader } from './common.tsx';
import { PROVISIONAL_NOTE } from '../challenges/check.ts';
import { CHALLENGE_TYPES, type ChallengeTypeId } from '../challenges/tasks.ts';
import { SelectionTasks, SELECTION_IDS } from '../challenges/SelectionTasks.tsx';
import { ConnectTasks, CONNECT_IDS } from '../challenges/ConnectTasks.tsx';
import { RepairTasks, REPAIR_IDS } from '../challenges/RepairTasks.tsx';
import { ViewFilterTasks, VIEW_IDS } from '../challenges/ViewFilterTasks.tsx';
import { ImpactTasks, IMPACT_IDS } from '../challenges/ImpactTasks.tsx';
import { ComparisonTasks, COMPARISON_IDS } from '../challenges/ComparisonTasks.tsx';
import type { Report } from '../challenges/ui.tsx';
import { revealInMain } from '../lib/util.ts';
import '../challenges/challenges.css';

/* ── Challenges (PLAN.md 2.12, STYLE.md 14) ─────────────────────────────────── */

const SECTIONS: Record<ChallengeTypeId, { ids: string[]; intro: ReactNode; note: string; render: (reportFor: (id: string) => Report) => ReactNode }> = {
  selection: {
    ids: SELECTION_IDS,
    intro: 'Read a short description from university life and pick the element type that fits. Where two types are both reasonable, both are accepted and the feedback says why.',
    note: 'Checked against EnterArch’s provisional ArchiMate 4 inventory, not the licensed specification. Explanations use its meanings and give the ArchiMate 3.2 name Archi uses.',
    render: (r) => <SelectionTasks reportFor={r} />,
  },
  connect: {
    ids: CONNECT_IDS,
    intro: 'Relationships have a direction and are only permitted between certain types. First the rules decide whether a relationship is permitted; then the statement decides whether it says the right thing.',
    note: PROVISIONAL_NOTE,
    render: (r) => <ConnectTasks reportFor={r} />,
  },
  repair: {
    ids: REPAIR_IDS,
    intro: 'Each model has relationships the validator rejects. Choose a fix per problem. Check applies your fixes to a copy, runs the validator (it must report zero errors) and then checks that the model still says what its author meant. Any fix that does both passes.',
    note: `${PROVISIONAL_NOTE} The validator is the one the Modeler uses.`,
    render: (r) => <RepairTasks reportFor={r} />,
  },
  viewpoint: {
    ids: VIEW_IDS,
    intro: 'A view shows one stakeholder the part of a model that answers their concern. Select the elements that belong in each generated view. The expected answer comes from running EnterArch’s view query on the model, so you are checked against exactly what EnterArch would generate.',
    note: 'Checked against EnterArch’s provisional view catalogue on a model that passes its provisional rules. EnterArch-generated views are EnterArch conventions, not the C260 viewpoints.',
    render: (r) => <ViewFilterTasks reportFor={r} />,
  },
  impact: {
    ids: IMPACT_IDS,
    intro: 'An impact propagation run answers “if this fails, what is affected, and when?”. Predict what the engine reports, then compare. The feedback explains each answer with the path the impact takes.',
    note: 'Checked against the run of EnterArch’s impact engine on a model that passes EnterArch’s provisional rules, under EnterArch’s impact convention v1 (not a rule of the ArchiMate specification).',
    render: (r) => <ImpactTasks reportFor={r} />,
  },
  comparison: {
    ids: COMPARISON_IDS,
    intro: 'Two runs of the same model differ in one parameter. Read the results side by side and choose the statement that is true. The correct statement is computed from the two runs, and the feedback explains it with the numbers.',
    note: 'Checked against seeded runs of EnterArch’s capacity and Monte Carlo risk engines, on models that pass EnterArch’s provisional rules. The figures are synthetic.',
    render: (r) => <ComparisonTasks reportFor={r} />,
  },
};

export function ChallengesPage() {
  const [results, setResults] = useState<Record<string, boolean>>({});
  const reporters = useMemo(() => new Map<string, Report>(), []);
  const reportFor = useCallback(
    (id: string): Report => {
      let r = reporters.get(id);
      if (!r) {
        r = (ok) =>
          setResults((prev) => {
            const next = { ...prev };
            if (ok === null) delete next[id];
            else next[id] = ok;
            return next;
          });
        reporters.set(id, r);
      }
      return r;
    },
    [reporters],
  );
  const counts = Object.fromEntries(CHALLENGE_TYPES.map((t) => [t.id, SECTIONS[t.id].ids.filter((id) => results[id]).length])) as Record<ChallengeTypeId, number>;
  const total = CHALLENGE_TYPES.reduce((n, t) => n + SECTIONS[t.id].ids.length, 0);
  const done = CHALLENGE_TYPES.reduce((n, t) => n + counts[t.id], 0);

  const jump = (id: ChallengeTypeId) => (e: React.MouseEvent) => {
    e.preventDefault();
    const heading = document.getElementById(`ch-${id}-title`);
    revealInMain(heading, 'start');
    heading?.focus({ preventScroll: true });
  };

  return (
    <div className="page page--wide ch-page">
      <PageHeader
        title="Challenges"
        description="Formative practice in six kinds of task. Answers are checked for legality first, then against the task. Trying again resets only that task, and no project is changed."
      />
      <div className="callout callout--warning ch-warning">
        <TriangleAlert aria-hidden="true" />
        <div>
          Answers are checked against <strong>EnterArch’s provisional rules</strong> ({RULES_PACKAGE.revision}), which are not C260 Appendix B. Professional tools such as Archi use ArchiMate 3.2; where names differ, the feedback gives the 3.2 name.
        </div>
      </div>
      <div className="ch-layout">
        <nav className="ch-index card" aria-label="Challenge types">
          <h2 className="ch-index__title">Challenge types</h2>
          <ol className="ch-index__list">
            {CHALLENGE_TYPES.map((t) => {
              const n = SECTIONS[t.id].ids.length;
              return (
                <li key={t.id}>
                  <a href={`#ch-${t.id}`} onClick={jump(t.id)} className="ch-index__link">
                    <span className="ch-index__name">{t.title}</span>
                    <span className={`badge ${counts[t.id] === n ? 'badge--success' : ''}`}>
                      {counts[t.id]}/{n}
                    </span>
                  </a>
                  <span className="hint">{t.short}</span>
                </li>
              );
            })}
          </ol>
          <div className="ch-index__total">
            <span>
              {done} of {total} correct
            </span>
            <div className="progress" role="progressbar" aria-label="Challenges correct" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
              <div className="progress__fill" style={{ width: `${(done / total) * 100}%` }} />
            </div>
          </div>
        </nav>
        <div className="ch-main stack">
          {CHALLENGE_TYPES.map((t) => {
            const sec = SECTIONS[t.id];
            return (
              <section key={t.id} id={`ch-${t.id}`} className="card ch-section" aria-labelledby={`ch-${t.id}-title`}>
                <header className="ch-section__head">
                  <h2 id={`ch-${t.id}-title`} tabIndex={-1}>
                    {t.title}
                  </h2>
                  <span className={`badge ${counts[t.id] === sec.ids.length ? 'badge--success' : 'badge--primary'}`} data-testid={`progress-${t.id}`}>
                    {counts[t.id]} of {sec.ids.length} correct
                  </span>
                </header>
                <p className="ch-section__intro">{sec.intro}</p>
                <p className="hint ch-section__note">{sec.note}</p>
                {sec.render(reportFor)}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
