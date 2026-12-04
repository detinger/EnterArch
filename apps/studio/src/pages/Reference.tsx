import { useMemo, useState } from 'react';
import { ASPECT_LABELS, getEdition, legacy32NamesFor, MAPPING_32_TO_4, typeLabel, type ReviewStatus, type SourceRef } from '@enterarch/archimate-core';
import { Link } from 'react-router-dom';
import { LESSONS } from '../learn/lessons.ts';
import { allRules, buildMatrix, RELATIONSHIP_LETTERS, RELATIONSHIP_ORDER, RULES_PACKAGE } from '@enterarch/archimate-rules';
import { TypePreview } from '@enterarch/archimate-renderer';
import { AREA_LABELS, CAPABILITIES, coverageReport, type CoverageArea } from '@enterarch/conformance';
import { revealInMain, useNotationTheme } from '../lib/util.ts';
import { PageHeader } from './common.tsx';
import { PrereleaseNotice } from '../shell/Shell.tsx';

const SECTIONS = [
  ['coverage', 'Coverage and release gate'],
  ['elements', 'Element types'],
  ['relationships', 'Relationship types'],
  ['matrix', 'Relationship matrix'],
  ['rules', 'Rule patterns'],
  ['mapping', 'ArchiMate 3.2 → 4'],
  ['capabilities', 'Capabilities and evidence'],
  ['sources', 'Sources'],
] as const;

export function ReferencePage() {
  const edition = getEdition('archimate-4');
  const theme = useNotationTheme();
  const report = useMemo(() => coverageReport('archimate-4'), []);
  const rules = useMemo(() => allRules('archimate-4'), []);
  const [q, setQ] = useState('');
  /** Lessons whose example uses each element type (reference ↔ lesson cross-links). */
  const taughtIn = useMemo(() => {
    const m = new Map<string, { id: string; unit: number; title: string }[]>();
    for (const l of LESSONS) {
      const types = new Set(Object.values(l.example.build().elements).map((e) => e.type));
      for (const t of types) m.set(t, [...(m.get(t) ?? []), { id: l.id, unit: l.unit, title: l.title }]);
    }
    return m;
  }, []);
  const types = edition.elementTypes.filter((t) => !q || `${t.name} ${t.id} ${t.aliases.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const sources = useMemo(() => {
    const m = new Map<string, SourceRef>();
    for (const t of edition.elementTypes) for (const s of t.sources) m.set(s.title, s);
    for (const r of edition.relationshipTypes) for (const s of r.sources) m.set(s.title, s);
    for (const r of rules) for (const s of r.sources) m.set(s.title, s);
    return [...m.values()];
  }, [edition, rules]);

  return (
    <div className="page page--wide">
      <PageHeader
        eyebrow={edition.document}
        title="Reference"
        description="The inventory, rules and notation that Studio, validation and publishing all use. Each record shows its review status and sources."
      />
      <PrereleaseNotice />
      <div className="reference" style={{ marginTop: 16 }}>
        <nav className="reference__index card" aria-label="Reference sections">
          <ul className="compact-list" style={{ listStyle: 'none', paddingLeft: 0 }}>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#ref-${id}`} onClick={(e) => { e.preventDefault(); revealInMain(document.getElementById(`ref-${id}`), 'start'); }}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
          <p className="hint">Status: <span className="status-dot status-dot--unresolved" />unresolved · <span className="status-dot status-dot--provisional" />provisional · <span className="status-dot status-dot--reviewed" />reviewed</p>
        </nav>
        <div className="stack">
          <section id="ref-coverage" className="card">
            <h2>Coverage and release gate</h2>
            <p>
              <strong>Release gate: {report.releaseGate.open ? 'open' : 'closed'}.</strong> {report.releaseGate.blockers} of {report.rows.length} records are not yet reviewed against the authorized specification. Inventory {report.revisions.inventory} · rules {report.revisions.rules} · notation {report.revisions.notation}.
            </p>
            <ul className="compact-list">{report.releaseGate.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>Area</th>
                    <th className="num">Unresolved</th>
                    <th className="num">Provisional</th>
                    <th className="num">Reviewed</th>
                  </tr>
                </thead>
                <tbody>
                  {(Object.keys(report.summary) as CoverageArea[]).map((a) => (
                    <tr key={a}>
                      <td>{AREA_LABELS[a]}</td>
                      <td className="num">{report.summary[a].unresolved}</td>
                      <td className="num">{report.summary[a].provisional}</td>
                      <td className="num">{report.summary[a].reviewed}</td>
                    </tr>
                  ))}
                  <tr>
                    <th>Total</th>
                    <th className="num">{report.totals.unresolved}</th>
                    <th className="num">{report.totals.provisional}</th>
                    <th className="num">{report.totals.reviewed}</th>
                  </tr>
                </tbody>
              </table>
            </div>
            <h4>Incomplete scope in this build</h4>
            <ul className="compact-list">{report.incompleteScope.map((s) => <li key={s}>{s}</li>)}</ul>
          </section>

          <section id="ref-elements" className="card">
            <div className="card__title">
              <h2>Element types ({edition.elementTypes.length})</h2>
              <input className="input input--sm" style={{ maxWidth: 220 }} placeholder="Filter types" aria-label="Filter element types" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <p className="hint">{edition.inventoryNote}</p>
            {edition.domains.map((d) => {
              const rows = types.filter((t) => t.domain === d.id);
              if (!rows.length) return null;
              return (
                <div key={d.id}>
                  <h3>{d.name} {edition.domainTerm}</h3>
                  <div className="table-wrap">
                    <table className="table table--compact">
                      <thead>
                        <tr>
                          <th style={{ width: 52 }} aria-label="Symbol" />
                          <th>Type</th>
                          <th>Aspect</th>
                          <th>Meaning (EnterArch wording)</th>
                          <th>In Archi (3.2)</th>
                          <th>In lessons</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((t) => (
                          <tr key={t.id}>
                            <td>
                              <TypePreview typeId={t.id} theme={theme} size={40} />
                            </td>
                            <td>
                              <strong>{t.name}</strong>
                              {t.aliases.length > 0 && <div className="hint">also: {t.aliases.join(', ')}</div>}
                            </td>
                            <td>{ASPECT_LABELS[t.aspect]}{t.subAspect !== 'none' ? ` (${t.subAspect})` : ''}</td>
                            <td>{t.meaning}</td>
                            <td>{legacy32NamesFor(t.id)}</td>
                            <td>
                              {(taughtIn.get(t.id) ?? []).map((l) => (
                                <Link key={l.id} to={`/learn/${l.id}`} title={l.title} className="badge" style={{ marginRight: 4 }}>
                                  Unit {l.unit}
                                </Link>
                              ))}
                            </td>
                            <td><Status s={t.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
            <p className="hint">Junction (And / Or): <Status s={edition.junction.status} /> {edition.junction.note}</p>
          </section>

          <section id="ref-relationships" className="card">
            <h2>Relationship types ({edition.relationshipTypes.length})</h2>
            <div className="table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>Letter</th>
                    <th>Relationship</th>
                    <th>Category</th>
                    <th>Reading (source → target)</th>
                    <th>Attributes</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {edition.relationshipTypes.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{RELATIONSHIP_LETTERS[r.id]}</td>
                      <td>
                        <strong>{r.name}</strong>
                        {r.note && <div className="hint">{r.note}</div>}
                      </td>
                      <td>{r.category}</td>
                      <td>{r.reading}</td>
                      <td>{r.attributes.join(', ') || '—'}</td>
                      <td><Status s={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="ref-matrix" className="card">
            <h2>Relationship matrix</h2>
            <p className="hint">
              Rows are sources, columns are targets. Letters: {RELATIONSHIP_ORDER.map((r) => `${RELATIONSHIP_LETTERS[r]} ${typeLabel('archimate-4', r)}`).join(' · ')}. Generated from the provisional rule patterns, which are not C260 Appendix B.
            </p>
            <RelationshipLetterMatrix />
          </section>

          <section id="ref-rules" className="card">
            <h2>Rule patterns ({rules.length})</h2>
            <p className="hint">{RULES_PACKAGE.basis}</p>
            <div className="table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>Id</th>
                    <th>Relationships</th>
                    <th>Basis</th>
                    <th>Explanation</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.id}</td>
                      <td>{r.relationships.map((x) => typeLabel('archimate-4', x)).join(', ')}</td>
                      <td>{r.basis}</td>
                      <td>
                        {r.explanation}
                        {r.note && <div className="hint">{r.note}</div>}
                      </td>
                      <td><Status s={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="ref-mapping" className="card">
            <h2>ArchiMate 3.2 → 4 mapping ({MAPPING_32_TO_4.length} types)</h2>
            <p className="hint">Used for future migration. Import of 3.2 models is not available in this build.</p>
            <div className="table-wrap" style={{ maxHeight: 480 }}>
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>3.2 type</th>
                    <th>Change</th>
                    <th>ArchiMate 4</th>
                    <th>Guidance</th>
                  </tr>
                </thead>
                <tbody>
                  {MAPPING_32_TO_4.map((m) => (
                    <tr key={m.from}>
                      <td className="mono">{m.from}</td>
                      <td>
                        <span className={`badge${m.kind === 'removed' ? ' badge--error' : m.kind === 'merged' ? ' badge--warning' : m.kind === 'moved' ? ' badge--primary' : ''}`}>{m.kind}</span>
                      </td>
                      <td>{m.to ? `${typeLabel('archimate-4', m.to)}${m.domainContext ? ` (context: ${m.domainContext})` : ''}` : '—'}</td>
                      <td className="hint">{m.suggestion ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="ref-capabilities" className="card">
            <h2>Capabilities and evidence</h2>
            <p className="hint">A capability is listed as available only when automated tests exercise it. <code>npm run coverage:report</code> checks that each evidence file exists.</p>
            <div className="table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th>Capability</th>
                    <th>Module</th>
                    <th>Status</th>
                    <th>Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {CAPABILITIES.map((c) => (
                    <tr key={c.id}>
                      <td>
                        {c.title}
                        {c.note && <div className="hint">{c.note}</div>}
                      </td>
                      <td>{c.module}</td>
                      <td>
                        <span className={`badge${c.status === 'available' ? ' badge--success' : c.status === 'partial' ? ' badge--warning' : ''}`}>{c.status}</span>
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>{c.evidence.join('\n') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="ref-sources" className="card">
            <h2>Sources</h2>
            <p className="hint">
              Only facts are recorded from public pages: concept names, removals and merges. No specification prose or figures are reproduced. The licensed C260 text has not been reviewed for this build.
            </p>
            <ul className="compact-list">
              {sources.map((s) => (
                <li key={s.title}>
                  <span className="badge">{s.kind}</span> {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
                  {s.accessed && <span className="hint"> · accessed {s.accessed}</span>}
                  {s.note && <div className="hint">{s.note}</div>}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function Status({ s }: { s: ReviewStatus }) {
  return (
    <span className="cluster" style={{ gap: 0, flexWrap: 'nowrap' }}>
      <span className={`status-dot status-dot--${s}`} aria-hidden="true" />
      {s}
    </span>
  );
}

function RelationshipLetterMatrix() {
  const m = useMemo(() => buildMatrix('archimate-4'), []);
  const label = (t: string) => typeLabel('archimate-4', t);
  return (
    <div className="table-wrap" style={{ maxHeight: 640 }}>
      <table className="letter-matrix">
        <thead>
          <tr>
            <th aria-label="Source \\ target" />
            {m.types.map((t) => (
              <th key={t} scope="col">{label(t)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {m.types.map((s) => (
            <tr key={s}>
              <th scope="row">{label(s)}</th>
              {m.types.map((t) => {
                const v = m.cells[`${s}|${t}`];
                return (
                  <td key={t} className={v ? undefined : 'is-empty'} title={`${label(s)} → ${label(t)}: ${v || 'none'}`}>
                    {v || '·'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
