import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Layers } from 'lucide-react';
import { isEditionSupported, relationshipType, type Element, type Project, type Property, type Relationship, type View } from '@enterarch/archimate-core';
import type { NotationTheme } from '@enterarch/archimate-notation';
import { TypePreview } from '@enterarch/archimate-renderer';
import type { PublishBundle } from '@enterarch/publisher/read';
import { conceptName, domainName, elementDomain, safeTypeLabel, type ModelIndex } from '../model-index.ts';
import { formatDate } from './Header.tsx';

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

interface Nav {
  /** Select a concept and reveal it in a view that shows it. */
  onNavigate: (conceptId: string) => void;
  onOpenView: (viewId: string, conceptId?: string) => void;
}

/** Documentation is always plain text: rendered as a text node, never as markup. */
function Documentation({ text }: { text: string }) {
  return (
    <section className="vw-section" aria-label="Documentation">
      <h3 className="vw-section__title">Documentation</h3>
      {text.trim() ? (
        <div className="vw-doc" data-testid="documentation">
          {text}
        </div>
      ) : (
        <p className="hint">No documentation.</p>
      )}
    </section>
  );
}

function Properties({ properties }: { properties: Property[] }) {
  return (
    <section className="vw-section" aria-label="Properties">
      <h3 className="vw-section__title">
        Properties <span className="num subtle">({properties.length})</span>
      </h3>
      {properties.length === 0 ? (
        <p className="hint">No properties.</p>
      ) : (
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Value</th>
                <th scope="col">Unit</th>
              </tr>
            </thead>
            <tbody>
              {properties.map((p, i) => (
                <tr key={`${p.key}-${i}`}>
                  <th scope="row" className="vw-prop-key">
                    {p.key}
                  </th>
                  <td className="vw-prop-value">{p.value}</td>
                  <td>{p.unit ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ViewsList({ conceptId, project, index, onOpenView }: { conceptId: string; project: Project; index: ModelIndex } & Pick<Nav, 'onOpenView'>) {
  const viewIds = index.viewsByConcept.get(conceptId) ?? [];
  const byId = new Map(project.views.map((v) => [v.id, v]));
  return (
    <section className="vw-section" aria-label="Views">
      <h3 className="vw-section__title">
        Appears in <span className="num subtle">({viewIds.length})</span>
      </h3>
      {viewIds.length === 0 ? (
        <p className="hint">Not shown in any view in this publication.</p>
      ) : (
        <ul className="row-list">
          {viewIds.map((id) => {
            const count = index.occurrenceCount.get(id)?.get(conceptId) ?? 0;
            return (
              <li key={id}>
                <button type="button" className="row row--interactive" onClick={() => onOpenView(id, conceptId)}>
                  <Layers size={13} aria-hidden="true" />
                  <span className="row__label">{byId.get(id)?.name || 'Untitled view'}</span>
                  {count > 1 && <span className="row__meta num">{count}×</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RelationshipList({ title, direction, items, project, onNavigate }: { title: string; direction: 'in' | 'out'; items: Relationship[]; project: Project } & Pick<Nav, 'onNavigate'>) {
  return (
    <div className="vw-rel-group">
      <h4 className="vw-subtitle">
        {title} <span className="num subtle">({items.length})</span>
      </h4>
      {items.length === 0 ? (
        <p className="hint">None.</p>
      ) : (
        <ul className="row-list">
          {items.map((r) => {
            const other = direction === 'out' ? r.target : r.source;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  className="row row--interactive vw-rel-row"
                  onClick={() => onNavigate(r.id)}
                  aria-label={`${safeTypeLabel(project, r.type)} ${direction === 'out' ? 'to' : 'from'} ${conceptName(project, other)}${r.name ? `, named ${r.name}` : ''}`}
                >
                  {direction === 'out' ? <ArrowRight size={13} aria-hidden="true" /> : <ArrowLeft size={13} aria-hidden="true" />}
                  <span className="vw-rel-row__main">
                    <span className="vw-rel-row__type">{safeTypeLabel(project, r.type)}</span>
                    <span className="vw-rel-row__other">{conceptName(project, other)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function ElementDetails({ element, project, index, theme, ...nav }: { element: Element; project: Project; index: ModelIndex; theme: NotationTheme } & Nav) {
  const domain = elementDomain(project, element);
  return (
    <article className="vw-details__body" aria-labelledby="vw-details-title">
      <div className="vw-details__head">
        <span className="vw-details__symbol" aria-hidden="true">
          <TypePreview typeId={element.type} theme={theme} size={40} />
        </span>
        <div className="vw-details__heading">
          <p className="eyebrow">Element</p>
          <h2 id="vw-details-title" className="vw-details__title" data-testid="details-title">
            {conceptName(project, element.id)}
          </h2>
        </div>
      </div>
      <dl className="vw-fields">
        <Field label="Type">{safeTypeLabel(project, element.type)}</Field>
        {element.specialization && <Field label="Specialization">{element.specialization}</Field>}
        {domain && (
          <Field label="Domain">
            {domainName(project, domain)}
            {element.domainContext && <span className="subtle"> (declared context)</span>}
          </Field>
        )}
        {element.junctionType && <Field label="Junction">{element.junctionType === 'and' ? 'And' : 'Or'}</Field>}
        <Field label="ID">
          <code className="vw-id" data-testid="details-id">
            {element.id}
          </code>
        </Field>
      </dl>
      <Documentation text={element.documentation} />
      <Properties properties={element.properties} />
      <section className="vw-section" aria-label="Relationships">
        <h3 className="vw-section__title">Relationships</h3>
        <RelationshipList title="Outgoing" direction="out" items={index.outgoing.get(element.id) ?? []} project={project} onNavigate={nav.onNavigate} />
        <RelationshipList title="Incoming" direction="in" items={index.incoming.get(element.id) ?? []} project={project} onNavigate={nav.onNavigate} />
      </section>
      <ViewsList conceptId={element.id} project={project} index={index} onOpenView={nav.onOpenView} />
    </article>
  );
}

function RelationshipDetails({ relationship: r, project, index, ...nav }: { relationship: Relationship; project: Project; index: ModelIndex } & Nav) {
  const def = isEditionSupported(project.edition) ? relationshipType(project.edition, r.type) : undefined;
  const reading = def?.reading.replace('{source}', conceptName(project, r.source)).replace('{target}', conceptName(project, r.target));
  const end = (id: string) => (
    <button type="button" className="vw-link" onClick={() => nav.onNavigate(id)}>
      {conceptName(project, id)}
    </button>
  );
  return (
    <article className="vw-details__body" aria-labelledby="vw-details-title">
      <div className="vw-details__heading">
        <p className="eyebrow">Relationship</p>
        <h2 id="vw-details-title" className="vw-details__title" data-testid="details-title">
          {conceptName(project, r.id)}
        </h2>
      </div>
      {reading && <p className="vw-reading">{reading}</p>}
      <dl className="vw-fields">
        <Field label="Type">{safeTypeLabel(project, r.type)}</Field>
        <Field label="Source">{end(r.source)}</Field>
        <Field label="Target">{end(r.target)}</Field>
        {r.accessMode && <Field label="Access mode">{r.accessMode === 'readwrite' ? 'Read/write' : r.accessMode[0].toUpperCase() + r.accessMode.slice(1)}</Field>}
        {r.influenceStrength && <Field label="Influence strength">{r.influenceStrength}</Field>}
        {r.type === 'association' && <Field label="Directed">{r.directed ? 'Yes' : 'No'}</Field>}
        {(r.sourceMultiplicity || r.targetMultiplicity) && (
          <Field label="Multiplicity">
            <span className="mono">
              {r.sourceMultiplicity ?? '–'} → {r.targetMultiplicity ?? '–'}
            </span>
          </Field>
        )}
        <Field label="ID">
          <code className="vw-id" data-testid="details-id">
            {r.id}
          </code>
        </Field>
      </dl>
      <Documentation text={r.documentation} />
      <Properties properties={r.properties} />
      <ViewsList conceptId={r.id} project={project} index={index} onOpenView={nav.onOpenView} />
    </article>
  );
}

function PublicationSummary({ bundle, view }: { bundle: PublishBundle; view: View | undefined }) {
  const inc = bundle.includes;
  return (
    <div className="vw-details__body">
      {view && (
        <section className="vw-section" aria-label="Current view">
          <p className="eyebrow">View</p>
          <h2 className="vw-details__title">{view.name || 'Untitled view'}</h2>
          <p className="hint num">
            {plural(view.nodes.length, 'element')} · {plural(view.connections.length, 'relationship')}
          </p>
          {view.documentation.trim() && <div className="vw-doc">{view.documentation}</div>}
        </section>
      )}
      <p className="hint">Select an element or relationship on the diagram, in search or in the Domain × aspect table to inspect it.</p>
      <section className="vw-section" aria-label="This publication">
        <h3 className="vw-section__title">This publication</h3>
        <dl className="vw-fields">
          <Field label="Scope">{bundle.scope === 'full-model' ? 'Full model' : 'Selected content'}</Field>
          <Field label="Published">
            <time dateTime={bundle.publishedAt}>{formatDate(bundle.publishedAt)}</time>
          </Field>
          <Field label="Contents">
            <span className="num">
              {plural(inc.views, 'view')}, {plural(inc.elements, 'element')}, {plural(inc.relationships, 'relationship')}
            </span>
          </Field>
          <Field label="Scenarios">
            <span className="num">
              {inc.scenarios || inc.runs ? `${plural(inc.scenarios, 'scenario overlay')}, ${plural(inc.runs, 'run record')} (included on request${inc.runs ? '; replay them in the Runs tab' : ''})` : 'Not included'}
            </span>
          </Field>
        </dl>
        {bundle.project.description.trim() && <div className="vw-doc">{bundle.project.description}</div>}
        <h4 className="vw-subtitle">Redactions</h4>
        {bundle.redactions.length === 0 ? (
          <p className="hint">None. Everything in the model at publication is included.</p>
        ) : (
          <ul className="vw-plain-list">
            {bundle.redactions.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
        {bundle.project.scenarios.length > 0 && (
          <>
            <h4 className="vw-subtitle">Scenario overlays</h4>
            <ul className="vw-plain-list">
              {bundle.project.scenarios.map((s) => (
                <li key={s.id}>
                  {s.name} <span className="subtle">({s.type})</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

export function DetailsPanel(props: { bundle: PublishBundle; index: ModelIndex; selectedId: string | null; view: View | undefined; theme: NotationTheme } & Nav) {
  const { bundle, index, selectedId } = props;
  const project = bundle.project;
  const element = selectedId ? project.elements[selectedId] : undefined;
  const relationship = selectedId ? project.relationships[selectedId] : undefined;
  return (
    <aside className="vw-details" aria-label="Details" data-testid="details">
      {element ? (
        <ElementDetails element={element} project={project} index={index} theme={props.theme} onNavigate={props.onNavigate} onOpenView={props.onOpenView} />
      ) : relationship ? (
        <RelationshipDetails relationship={relationship} project={project} index={index} onNavigate={props.onNavigate} onOpenView={props.onOpenView} />
      ) : (
        <PublicationSummary bundle={bundle} view={props.view} />
      )}
    </aside>
  );
}
