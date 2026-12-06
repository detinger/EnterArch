import {
  ARCHIMATE_32_TYPES,
  ASPECT_LABELS,
  SRC_HEXARCH_MEANING,
  SRC_BIZZDESIGN,
  SRC_C226_IMPLEMENTER,
  SRC_C260_SUMMARY,
  SRC_LINKED_ARCHI,
  elementType,
  getEdition,
  legacy32TypeFor,
  typeLabel,
  type DomainId,
  type Project,
  type RelationshipTypeId,
  type SourceRef,
} from '@hexarch/archimate-core';
import { checkRelationship, RELATIONSHIP_ORDER } from '@hexarch/archimate-rules';
import { IMPACT_POLICY, candidateBottlenecks, reach } from '@hexarch/analysis';
import { runScenario, type ImpactRunRecord, type ImpactScenarioParams } from '@hexarch/simulation';
import { exportArchimate3, type Archimate3Export } from '@hexarch/io';
import { buildBundle } from '@hexarch/publisher';
import { assemble, assembleModel, type El, type Rel } from '../examples/build.ts';

/**
 * Learn (PLAN.md 2.11): six units, each with an explanation in HEXarch's own words, a canvas
 * example that the rule engine validates, an activity and a debrief. Activity answers are not
 * typed in: each is computed from the example by the same rule, analysis, simulation and export
 * code Studio uses, and lessons.test.ts pins them. Explanations follow HEXarch's provisional
 * ArchiMate 4 inventory, which has not been checked against the licensed specification.
 */

export interface Option {
  id: string;
  label: string;
}

export interface QuestionDef<F> {
  id: string;
  prompt: string;
  /** Several answers may be right; the learner must select all of them. */
  multiple?: boolean;
  options: (p: Project, f: F) => Option[];
  correct: (p: Project, f: F) => string[];
  /** Shown after an answer, right or wrong. */
  explain: (p: Project, f: F) => string;
}

export interface LessonDef<F = unknown> {
  id: string;
  unit: number;
  title: string;
  summary: string;
  objectives: string[];
  sections: { heading: string; paragraphs: string[] }[];
  example: { build: () => Project; caption: string };
  /** Facts the questions read, computed from the example (may run engines). */
  prepare: (p: Project) => F | Promise<F>;
  questions: QuestionDef<F>[];
  debrief: string[];
  /** For students who continue in Archi (ArchiMate 3.2). */
  archi: string[];
  sources: SourceRef[];
  practise: { label: string; to: string }[];
}

const define = <F>(l: LessonDef<F>): LessonDef<unknown> => l as unknown as LessonDef<unknown>;

const SRC_HEXARCH_CONVENTION: SourceRef = {
  kind: 'hexarch',
  title: 'HEXarch analysis and simulation conventions (stated with every result)',
  note: 'packages/analysis policy.ts and packages/simulation; HEXarch conventions, not ArchiMate semantics.',
};
const SRC_EXCHANGE: SourceRef = {
  kind: 'publisher-summary',
  title: 'The Open Group — ArchiMate Model Exchange File Format 3.1 (public XSDs)',
  url: 'https://www.opengroup.org/xsd/archimate/3.1/',
};

/* ── shared helpers ─────────────────────────────────────────────────────── */

const ED = 'archimate-4';
const nameOf = (p: Project, id: string) => p.elements[id]?.name ?? id;
const elementOptions = (p: Project, filter: (id: string) => boolean = () => true): Option[] =>
  Object.values(p.elements)
    .filter((e) => filter(e.id))
    .map((e) => ({ id: e.id, label: e.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
/** The domain an element sits in: its declared context for Common Domain types, else its type's domain. */
export const effectiveDomain = (p: Project, id: string): DomainId | undefined => {
  const e = p.elements[id];
  if (!e) return undefined;
  return (e.domainContext ?? elementType(ED, e.type)?.domain) as DomainId | undefined;
};
const domainName = (d: string) => getEdition(ED).domains.find((x) => x.id === d)?.name ?? d;
const relLabel = (t: string) => typeLabel(ED, t);
const list = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** A "which relationship expresses this sentence?" question: correct = intended types the rules permit. */
function relationshipQuestion(id: string, prompt: string, source: string, target: string, intent: RelationshipTypeId[]): QuestionDef<unknown> {
  const allowed = (p: Project, r: string) => checkRelationship(ED, p.elements[source].type, r as RelationshipTypeId, p.elements[target].type).allowed;
  return {
    id,
    prompt,
    options: () => RELATIONSHIP_ORDER.map((r) => ({ id: r, label: relLabel(r) })),
    correct: (p) => intent.filter((r) => allowed(p, r)),
    explain: (p) => {
      const ok = intent.filter((r) => allowed(p, r));
      const check = ok[0] ? checkRelationship(ED, p.elements[source].type, ok[0], p.elements[target].type) : null;
      return `${list(ok.map(relLabel))}: ${nameOf(p, source)} → ${nameOf(p, target)}. ${check?.rules[0]?.explanation ?? ''}`.trim();
    },
  };
}

/* ── Unit 1: notation and concepts ──────────────────────────────────────── */

export function lendingModel(): Project {
  const els: El[] = [
    { id: 'actor-librarian', type: 'business-actor', name: 'Librarian' },
    { id: 'role-clerk', type: 'role', name: 'Lending clerk', ctx: 'business' },
    { id: 'if-desk', type: 'business-interface', name: 'Lending desk' },
    { id: 'proc-lend', type: 'process', name: 'Lend a book', ctx: 'business' },
    { id: 'svc-lending', type: 'service', name: 'Book lending', ctx: 'business' },
    { id: 'bo-loan', type: 'business-object', name: 'Loan' },
  ];
  const rels: Rel[] = [
    { id: 'r-librarian-clerk', type: 'assignment', s: 'actor-librarian', t: 'role-clerk' },
    { id: 'r-clerk-lend', type: 'assignment', s: 'role-clerk', t: 'proc-lend' },
    { id: 'r-lend-svc', type: 'realization', s: 'proc-lend', t: 'svc-lending' },
    { id: 'r-desk-svc', type: 'assignment', s: 'if-desk', t: 'svc-lending' },
    { id: 'r-lend-loan', type: 'access', s: 'proc-lend', t: 'bo-loan', accessMode: 'write' },
  ];
  return assemble('Lesson: library lending', 'Lesson 1 example: who lends a book, what they do and what it produces.', 'Library lending', els, rels);
}

const unit1 = define<null>({
  id: 'notation-concepts',
  unit: 1,
  title: 'Notation and concepts',
  summary: 'Domains, aspects and the element types, and how a diagram shows them.',
  objectives: ['Name the three aspects: active structure, behaviour and passive structure', 'Tell internal behaviour from a service offered to others', 'Recognise Common Domain types and their domain context'],
  sections: [
    {
      heading: 'Who, what, and on what',
      paragraphs: [
        'Every ArchiMate model answers three questions about a piece of an organisation. Active structure is who or what does the work: an actor, a role, an application component, a node. Behaviour is the work itself: a process, a function, an event, a service. Passive structure is what the work uses or produces: a business object, a data object, an artifact.',
        'The same pattern repeats in every domain. In the business domain a librarian (active structure) lends a book (behaviour) and records a loan (passive structure); in the application domain a catalogue system runs a search over title records.',
      ],
    },
    {
      heading: 'Inside and outside',
      paragraphs: [
        'Behaviour and active structure each have an inside and an outside. A process is internal behaviour: the steps someone carries out. A service is the same behaviour seen from outside: what is offered, without how. An interface is the point of access to a service, such as a desk or a web page.',
        'Modelling services separately lets you change how work is done without changing what others rely on.',
      ],
    },
    {
      heading: 'Domains and the Common Domain',
      paragraphs: [
        'ArchiMate 4 groups element types into domains: Strategy, Business, Application, Technology, Motivation, and Implementation and migration. Behaviour and roles that look the same everywhere (Role, Collaboration, Process, Function, Event, Service, plus Path, Grouping and Location) sit in a Common Domain. You use one Process type everywhere and declare its domain context, for example business or application.',
        'In this build each element type has a box symbol with a small icon, and some have an icon-only form. The symbols are HEXarch placeholders: they have not been compared with the official figures.',
      ],
    },
  ],
  example: { build: lendingModel, caption: 'A librarian, in the role of lending clerk, lends a book. The process realizes the Book lending service, offered at the lending desk, and writes a Loan.' },
  prepare: () => null,
  questions: [
    {
      id: 'aspect-loan',
      prompt: 'Which aspect does “Loan” belong to?',
      options: () => (['active-structure', 'behavior', 'passive-structure'] as const).map((a) => ({ id: a, label: ASPECT_LABELS[a] })),
      correct: (p) => [elementType(ED, p.elements['bo-loan'].type)!.aspect],
      explain: () => 'A Loan is a business object: something the lending process writes. Objects that are used or produced are passive structure.',
    },
    {
      id: 'behaviour-elements',
      prompt: 'Which elements in the example are behaviour? Select all.',
      multiple: true,
      options: (p) => elementOptions(p),
      correct: (p) => Object.values(p.elements).filter((e) => elementType(ED, e.type)?.aspect === 'behavior').map((e) => e.id),
      explain: (p) => `${list(Object.values(p.elements).filter((e) => elementType(ED, e.type)?.aspect === 'behavior').map((e) => e.name))} describe work being done. Lending clerk is a role (who), Lending desk an interface (where it is offered).`,
    },
    {
      id: 'outside-behaviour',
      prompt: 'Which element is behaviour offered to others, without saying how it is done?',
      options: (p) => elementOptions(p),
      correct: (p) => Object.values(p.elements).filter((e) => { const d = elementType(ED, e.type); return d?.aspect === 'behavior' && d.subAspect === 'external'; }).map((e) => e.id),
      explain: () => 'Book lending is a service: external behaviour. Lend a book is the process that realizes it.',
    },
    {
      id: 'process-domain',
      prompt: 'In ArchiMate 4, which domain does the Process type itself belong to?',
      options: () => getEdition(ED).domains.map((d) => ({ id: d.id, label: d.name })),
      correct: () => [elementType(ED, 'process')!.domain],
      explain: () => 'Process is a Common Domain type. “Lend a book” declares the business domain context, so it is coloured and grouped with the business domain.',
    },
  ],
  debrief: [
    'Read any element by its aspect first: who does, what is done, what is used.',
    'Model the service when others depend on the behaviour; model the process when you need the steps.',
    'Common Domain types carry a domain context. Set it: projections, colours and the Archi export depend on it.',
  ],
  archi: [
    'Archi (ArchiMate 3.2) has separate types per layer: Lending clerk is a Business Role, Lend a book a Business Process, Book lending a Business Service.',
    'Archi calls the domains “layers”. Its palette groups Strategy, Business, Application, Technology & Physical, Motivation, Implementation & Migration, and Other.',
  ],
  sources: [SRC_C260_SUMMARY, SRC_BIZZDESIGN, SRC_LINKED_ARCHI, SRC_HEXARCH_MEANING],
  practise: [
    { label: 'Reference: element types', to: '/reference' },
    { label: 'Challenge: selection', to: '/challenges' },
  ],
});

/* ── Unit 2: relationships and viewpoints ───────────────────────────────── */

export function catalogueModel(): Project {
  const els: El[] = [
    { id: 'proc-lend', type: 'process', name: 'Lend a book', ctx: 'business' },
    { id: 'proc-return', type: 'process', name: 'Return a book', ctx: 'business' },
    { id: 'svc-search', type: 'service', name: 'Catalogue search', ctx: 'application' },
    { id: 'fn-search', type: 'function', name: 'Search titles', ctx: 'application' },
    { id: 'app-catalogue', type: 'application-component', name: 'Catalogue system' },
    { id: 'do-title', type: 'data-object', name: 'Title record' },
  ];
  const rels: Rel[] = [
    { id: 'r-catalogue-search', type: 'assignment', s: 'app-catalogue', t: 'fn-search' },
    { id: 'r-search-svc', type: 'realization', s: 'fn-search', t: 'svc-search' },
    { id: 'r-svc-lend', type: 'serving', s: 'svc-search', t: 'proc-lend' },
    { id: 'r-search-title', type: 'access', s: 'fn-search', t: 'do-title', accessMode: 'read' },
    { id: 'r-lend-return', type: 'triggering', s: 'proc-lend', t: 'proc-return' },
  ];
  return assemble('Lesson: library catalogue', 'Lesson 2 example: an application service supporting lending.', 'Catalogue support', els, rels);
}

const unit2 = define<null>({
  id: 'relationships-views',
  unit: 2,
  title: 'Relationships and viewpoints',
  summary: 'Structural, dependency and dynamic relationships; reading them from source to target; choosing what a view shows.',
  objectives: ['Choose the relationship that says what a sentence says', 'Read a relationship in its direction', 'Explain why a view shows only part of a model'],
  sections: [
    {
      heading: 'Four families of relationships',
      paragraphs: [
        'Structural relationships say how things are built: composition (a part that cannot exist on its own), aggregation (a looser grouping), assignment (who or what performs behaviour) and realization (something concrete makes something abstract real, as a process realizes a service).',
        'Dependency relationships say who relies on whom: serving (a service supports a user), access (behaviour reads or writes an object) and influence (motivation elements push each other). Dynamic relationships order behaviour: triggering (one step starts the next) and flow (something passes from one to another). Specialization and association complete the set.',
      ],
    },
    {
      heading: 'Read from source to target',
      paragraphs: [
        'A relationship has a direction, and the sentence it makes only works one way: “Catalogue search serves Lend a book”, not the reverse. Before drawing a line, say the sentence aloud with the source first.',
        'Not every relationship is allowed between every pair of types. HEXarch checks each line against its rules when you draw it, and the “why not?” explanation names the types that would be allowed instead. These rules are HEXarch’s provisional patterns, not the specification’s tables.',
      ],
    },
    {
      heading: 'Views and viewpoints',
      paragraphs: [
        'A model holds everything; a view shows the part that answers one stakeholder’s question. A viewpoint is a reusable recipe for such views: which element and relationship types to show, for whom and why. A good view leaves things out on purpose.',
        'HEXarch offers its own generated views (Views page), such as an information view or a services view. They are HEXarch definitions, not the ArchiMate 4 example viewpoints, which need the licensed text.',
      ],
    },
  ],
  example: { build: catalogueModel, caption: 'The catalogue system performs Search titles, which realizes Catalogue search and reads Title records. The service supports Lend a book, which is followed by Return a book.' },
  prepare: () => null,
  questions: [
    relationshipQuestion('performs', '“The catalogue system performs Search titles.” Which relationship, from Catalogue system to Search titles?', 'app-catalogue', 'fn-search', ['assignment']),
    relationshipQuestion('supports', '“Catalogue search supports lending.” Which relationship, from Catalogue search to Lend a book?', 'svc-search', 'proc-lend', ['serving']),
    relationshipQuestion('reads', '“Search titles reads title records.” Which relationship, from Search titles to Title record?', 'fn-search', 'do-title', ['access']),
    relationshipQuestion('then', '“Lending a book is later followed by returning it.” Which relationship, from Lend a book to Return a book?', 'proc-lend', 'proc-return', ['triggering']),
    {
      id: 'direction',
      prompt: 'Which sentence reads the serving relationship in the example correctly?',
      options: (p) => {
        const r = p.relationships['r-svc-lend'];
        return [
          { id: 'forward', label: `${nameOf(p, r.source)} serves ${nameOf(p, r.target)}` },
          { id: 'reverse', label: `${nameOf(p, r.target)} serves ${nameOf(p, r.source)}` },
        ];
      },
      correct: () => ['forward'],
      explain: (p) => `The line is drawn from ${nameOf(p, 'svc-search')} (source) to ${nameOf(p, 'proc-lend')} (target): the service is what is relied on.`,
    },
  ],
  debrief: [
    'Say the sentence first, then pick the relationship: “performs” is assignment, “supports” serving, “reads or writes” access, “then” triggering.',
    'Direction carries meaning; a reversed line says something different and is often not allowed.',
    'A view is an answer to a question. Decide the question before choosing what to show.',
  ],
  archi: [
    'The relationship names are the same in Archi. Archi’s Magic Connector offers only the relationships its rules allow, much like HEXarch’s connect menu.',
    'ArchiMate 3.2 counts association among the dependency relationships; HEXarch lists it with specialization.',
    'In Archi a view’s viewpoint (Properties → Viewpoint) greys out types the viewpoint does not include.',
  ],
  sources: [SRC_C260_SUMMARY, SRC_C226_IMPLEMENTER, SRC_HEXARCH_MEANING],
  practise: [
    { label: 'Challenges: connect from and to', to: '/challenges' },
    { label: 'Reference: relationship matrix', to: '/reference' },
    { label: 'Views: generated views', to: '/views' },
  ],
});

/* ── Unit 3: cross-domain modelling ─────────────────────────────────────── */

export function courseworkModel(): Project {
  const els: El[] = [
    { id: 'goal-feedback', type: 'goal', name: 'Timely feedback to students' },
    { id: 'req-upload', type: 'requirement', name: 'Upload open around the clock' },
    { id: 'cap-assess', type: 'capability', name: 'Assessment' },
    { id: 'proc-submit', type: 'process', name: 'Submit coursework', ctx: 'business' },
    { id: 'proc-grade', type: 'process', name: 'Grade coursework', ctx: 'business' },
    { id: 'svc-upload', type: 'service', name: 'File upload', ctx: 'application' },
    { id: 'fn-uploads', type: 'function', name: 'Handle uploads', ctx: 'application' },
    { id: 'app-lms', type: 'application-component', name: 'Learning management system' },
    { id: 'svc-hosting', type: 'service', name: 'Hosting', ctx: 'technology' },
    { id: 'fn-host', type: 'function', name: 'Host the LMS', ctx: 'technology' },
    { id: 'node-server', type: 'node', name: 'LMS server' },
  ];
  const rels: Rel[] = [
    { id: 'r-req-goal', type: 'realization', s: 'req-upload', t: 'goal-feedback' },
    { id: 'r-upload-req', type: 'realization', s: 'svc-upload', t: 'req-upload' },
    { id: 'r-submit-cap', type: 'realization', s: 'proc-submit', t: 'cap-assess' },
    { id: 'r-grade-cap', type: 'realization', s: 'proc-grade', t: 'cap-assess' },
    { id: 'r-upload-submit', type: 'serving', s: 'svc-upload', t: 'proc-submit' },
    { id: 'r-upload-grade', type: 'serving', s: 'svc-upload', t: 'proc-grade' },
    { id: 'r-lms-uploads', type: 'assignment', s: 'app-lms', t: 'fn-uploads' },
    { id: 'r-uploads-upload', type: 'realization', s: 'fn-uploads', t: 'svc-upload' },
    { id: 'r-hosting-lms', type: 'serving', s: 'svc-hosting', t: 'app-lms' },
    { id: 'r-server-host', type: 'assignment', s: 'node-server', t: 'fn-host' },
    { id: 'r-host-hosting', type: 'realization', s: 'fn-host', t: 'svc-hosting' },
  ];
  return assemble('Lesson: coursework submission', 'Lessons 3 to 5 example: from a goal through business processes to the server underneath.', 'Coursework, end to end', els, rels);
}

const unit3 = define<null>({
  id: 'cross-domain',
  unit: 3,
  title: 'Cross-domain modelling',
  summary: 'Connecting strategy, business, application and technology; Common Domain behaviour with a declared context.',
  objectives: ['Follow a chain of services from technology to business', 'Connect business behaviour to a capability and a requirement', 'Use the domain context to place Common Domain elements'],
  sections: [
    {
      heading: 'Services connect the domains',
      paragraphs: [
        'Domains meet through services. Technology offers services that applications use; applications offer services that business processes use. In the example the LMS server performs Host the LMS, which realizes Hosting; Hosting serves the learning management system; the system performs Handle uploads, which realizes File upload; and File upload serves Submit coursework and Grade coursework.',
        'Drawing these chains is what makes a model useful: it shows which business work stops when a server stops, and which systems a process really depends on.',
      ],
    },
    {
      heading: 'Strategy and motivation sit on top',
      paragraphs: [
        'A capability is something the organisation is able to do, independent of how. Business behaviour realizes it: Submit and Grade coursework realize Assessment. Motivation explains why: File upload realizes the requirement that uploads stay open, and that requirement realizes the goal of timely feedback.',
      ],
    },
    {
      heading: 'Declare the context',
      paragraphs: [
        'File upload and Hosting are both of the Service type. Their domain context (application, technology) tells readers, projections and tools which domain they belong to. Without it a view grouped by domain cannot place them, and an export to ArchiMate 3.2 has to guess.',
      ],
    },
  ],
  example: { build: courseworkModel, caption: 'From the LMS server, through Hosting and the learning management system, to File upload and the two coursework processes, with the capability, requirement and goal above them.' },
  prepare: () => null,
  questions: [
    {
      id: 'through',
      prompt: 'Which application service does “Submit coursework” use?',
      options: (p) => elementOptions(p, (id) => id !== 'proc-submit'),
      correct: (p) => Object.values(p.relationships).filter((r) => r.type === 'serving' && r.target === 'proc-submit' && p.elements[r.source]?.type === 'service' && effectiveDomain(p, r.source) === 'application').map((r) => r.source),
      explain: () => 'File upload serves the process. Behind it, the learning management system performs Handle uploads, which realizes the service: business work depends on application services, not on components directly.',
    },
    {
      id: 'archi-name',
      prompt: '“File upload” is a Service with the application domain context. What type is it in Archi (ArchiMate 3.2)?',
      options: () => ['business-service', 'application-service', 'technology-service'].map((id) => ({ id, label: ARCHIMATE_32_TYPES.find((t) => t.id === id)!.name })),
      correct: (p) => [legacy32TypeFor(p.elements['svc-upload'])!.id],
      explain: (p) => legacy32TypeFor(p.elements['svc-upload'])!.note,
    },
    {
      id: 'domains',
      prompt: 'Which domains does the example connect? Select all.',
      multiple: true,
      options: () => getEdition(ED).domains.filter((d) => d.id !== 'common').map((d) => ({ id: d.id, label: d.name })),
      correct: (p) => [...new Set(Object.keys(p.elements).map((id) => effectiveDomain(p, id)!))],
      explain: (p) => `${list([...new Set(Object.keys(p.elements).map((id) => effectiveDomain(p, id)!))].map(domainName))}. Common Domain elements count in the domain of their declared context.`,
    },
    {
      id: 'tech-to-app',
      prompt: 'Which relationship connects the technology domain to the application domain?',
      options: (p) => Object.values(p.relationships).map((r) => ({ id: r.id, label: `${nameOf(p, r.source)} — ${relLabel(r.type)} → ${nameOf(p, r.target)}` })),
      correct: (p) => Object.values(p.relationships).filter((r) => effectiveDomain(p, r.source) === 'technology' && effectiveDomain(p, r.target) === 'application').map((r) => r.id),
      explain: () => 'Hosting (a technology service) serves the learning management system. The assignment and realization below it stay inside the technology domain.',
    },
  ],
  debrief: [
    'Connect domains through services: technology serves applications, applications serve business behaviour.',
    'Tie behaviour upward to the capability it realizes and the requirement it meets; that is how a model answers “why”.',
    'Always set the domain context of Common Domain elements.',
  ],
  archi: [
    'In Archi, Hosting is a Technology Service, File upload an Application Service, and the two processes Business Processes. Export for Archi writes them that way from the domain context.',
    'In Archi, the Layered viewpoint allows all of these element types in one view.',
  ],
  sources: [SRC_C260_SUMMARY, SRC_BIZZDESIGN, SRC_C226_IMPLEMENTER, SRC_HEXARCH_MEANING],
  practise: [
    { label: 'Example: campus service outage', to: '/examples' },
    { label: 'Views: domain projection', to: '/views' },
  ],
});

/* ── Unit 4: analysis ───────────────────────────────────────────────────── */

interface AnalysisFacts {
  impacted: string[];
  fromSubmit: string[];
  topBottleneck: string;
}

const unit4 = define<AnalysisFacts>({
  id: 'analysis',
  unit: 4,
  title: 'Analysis',
  summary: 'Directional reachability, traversal conventions, paths and candidate bottlenecks.',
  objectives: ['Ask a dependency question with a direction', 'Explain why the traversal convention changes the answer', 'Treat a bottleneck as a prompt for review'],
  sections: [
    {
      heading: 'Questions with a direction',
      paragraphs: [
        '“What is affected if the LMS server fails?” and “What does Submit coursework depend on?” are the same graph walked in opposite directions. Downstream follows impact away from a cause; upstream follows dependencies back from an element.',
        'Which relationships carry impact, and in which direction, is a convention. HEXarch’s impact convention lets impact flow from source to target along serving, realization, assignment, triggering and flow, from a part to its whole along composition and aggregation, and along access depending on whether data is read or written. Influence and association carry nothing. The convention is shown next to every result because another convention gives another answer.',
      ],
    },
    {
      heading: 'Paths, cycles and bottlenecks',
      paragraphs: [
        'For every element reached, HEXarch keeps the path that reached it, so you can check the reasoning. Cycles are listed separately. A candidate bottleneck is an element with a large downstream impact set: a reason to look closer, not a finding about the real system.',
      ],
    },
  ],
  example: { build: courseworkModel, caption: 'The coursework model from lesson 3. Analysis walks its relationships under the stated impact convention.' },
  prepare: (p) => {
    const down = (seed: string) => reach(p, { seeds: [seed], policy: IMPACT_POLICY, direction: 'downstream' }).reached.map((r) => r.elementId).filter((id) => id !== seed);
    return { impacted: down('node-server'), fromSubmit: down('proc-submit'), topBottleneck: candidateBottlenecks(p, 1)[0]?.elementId ?? '' };
  },
  questions: [
    {
      id: 'server-impact',
      prompt: 'Under HEXarch’s impact convention, which elements are affected if the LMS server fails? Select all.',
      multiple: true,
      options: (p) => elementOptions(p, (id) => id !== 'node-server'),
      correct: (_p, f) => f.impacted,
      explain: (p, f) => `${list(f.impacted.map((id) => nameOf(p, id)))}. Everything above the server depends on it through assignment, realization and serving, up to the capability and the goal.`,
    },
    {
      id: 'submit-impact',
      prompt: 'If “Submit coursework” fails, is “File upload” affected?',
      options: () => [
        { id: 'yes', label: 'Yes' },
        { id: 'no', label: 'No' },
      ],
      correct: (_p, f) => [f.fromSubmit.includes('svc-upload') ? 'yes' : 'no'],
      explain: (p, f) => `No: impact flows from the service to the process it serves, not back. A failed Submit coursework affects ${list(f.fromSubmit.map((id) => nameOf(p, id))) || 'nothing else'}.`,
    },
    {
      id: 'bottleneck',
      prompt: 'Which element has the largest downstream impact set (the top candidate bottleneck)?',
      options: (p) => elementOptions(p),
      correct: (_p, f) => [f.topBottleneck],
      explain: (p, f) => `${nameOf(p, f.topBottleneck)}: everything else in the model sits downstream of it. Treat that as a prompt to look for redundancy, not as proof of a weakness.`,
    },
  ],
  debrief: [
    'State the direction and the convention with every dependency answer.',
    'Check the path behind a surprising result; the error is usually in the model, not the analysis.',
    'Bottleneck candidates point you at places to review.',
  ],
  archi: [
    'Archi has no reachability analysis built in. Its Navigator shows an element’s incoming and outgoing relationships one step at a time; scripts (jArchi) can walk further.',
  ],
  sources: [SRC_HEXARCH_CONVENTION],
  practise: [{ label: 'Analysis workspace', to: '/analyze?tab=analysis' }],
});

/* ── Unit 5: simulation assumptions ─────────────────────────────────────── */

export const LESSON_IMPACT_PARAMS: ImpactScenarioParams = {
  seeds: [{ elementId: 'node-server', time: 0 }],
  policyId: IMPACT_POLICY.id,
  delays: {
    serving: { kind: 'uniform', min: 0.25, max: 1 },
    realization: { kind: 'fixed', value: 0.25 },
    assignment: { kind: 'fixed', value: 0.25 },
    access: { kind: 'fixed', value: 0.5 },
    triggering: { kind: 'fixed', value: 1 },
    flow: { kind: 'fixed', value: 1 },
    composition: { kind: 'fixed', value: 0 },
    aggregation: { kind: 'fixed', value: 0 },
  },
  resilient: [],
  maxTime: 48,
  maxEvents: 10_000,
  seed: 4242,
  timeUnit: 'h',
};

interface SimFacts {
  base: ImpactRunRecord;
  again: ImpactRunRecord;
  otherSeed: ImpactRunRecord;
  resilient: ImpactRunRecord;
}

const affectedIds = (r: ImpactRunRecord) => r.affected.map((a) => a.elementId);
const timeOf = (r: ImpactRunRecord, id: string) => r.affected.find((a) => a.elementId === id)?.firstTime;
const sameTimes = (a: ImpactRunRecord, b: ImpactRunRecord) => JSON.stringify(a.affected.map((x) => [x.elementId, x.firstTime])) === JSON.stringify(b.affected.map((x) => [x.elementId, x.firstTime]));
const fmt = (n: number | undefined) => (n === undefined ? '—' : `${Math.round(n * 100) / 100} h`);

async function impactRun(p: Project, params: ImpactScenarioParams): Promise<ImpactRunRecord> {
  const r = await runScenario(p, { mode: 'impact-propagation', params }, 'Lesson: LMS server failure');
  if (r.mode !== 'impact-propagation') throw new Error(r.mode);
  return r;
}

const unit5 = define<SimFacts>({
  id: 'simulation',
  unit: 5,
  title: 'Simulation assumptions',
  summary: 'Impact propagation over time: delays, seeds, resilience and how to read a trace.',
  objectives: ['Say which assumptions a simulation adds to a model', 'Explain what a seed makes reproducible', 'Predict the effect of marking an element resilient'],
  sections: [
    {
      heading: 'A model plus assumptions',
      paragraphs: [
        'An ArchiMate model has no clock. To ask “how fast does an outage spread?” you add assumptions: where it starts, how long each kind of relationship takes to pass it on, and which elements absorb it. HEXarch keeps these assumptions in a scenario next to the model, never inside it, and records them with every run.',
        'The semantics are HEXarch’s: impact follows the same convention as the analysis in lesson 4, with a delay drawn for each relationship it crosses.',
      ],
    },
    {
      heading: 'Seeds and reproducibility',
      paragraphs: [
        'Some delays are random, for example uniform between a quarter of an hour and an hour for serving. A seed fixes the sequence of random numbers, so the same model, scenario and seed always give the same trace. Change the seed and the random delays change; the set of affected elements does not.',
      ],
    },
    {
      heading: 'Resilience',
      paragraphs: [
        'Marking an element resilient means it absorbs an arriving impact and stops it from spreading further, for example a system with a working failover. Everything that is reached only through it is then no longer affected.',
      ],
    },
  ],
  example: { build: courseworkModel, caption: 'The coursework model again. The scenario starts an outage at the LMS server at time 0.' },
  prepare: async (p) => {
    const [base, again, otherSeed, resilient] = await Promise.all([
      impactRun(p, LESSON_IMPACT_PARAMS),
      impactRun(p, LESSON_IMPACT_PARAMS),
      impactRun(p, { ...LESSON_IMPACT_PARAMS, seed: 7 }),
      impactRun(p, { ...LESSON_IMPACT_PARAMS, resilient: ['app-lms'] }),
    ]);
    return { base, again, otherSeed, resilient };
  },
  questions: [
    {
      id: 'last',
      prompt: 'In the run with seed 4242, which business process is affected last?',
      options: (p) => elementOptions(p, (id) => id === 'proc-submit' || id === 'proc-grade'),
      correct: (_p, f) => {
        const s = timeOf(f.base, 'proc-submit')!;
        const g = timeOf(f.base, 'proc-grade')!;
        return s === g ? ['proc-submit', 'proc-grade'] : [s > g ? 'proc-submit' : 'proc-grade'];
      },
      explain: (_p, f) => `Submit coursework at ${fmt(timeOf(f.base, 'proc-submit'))}, Grade coursework at ${fmt(timeOf(f.base, 'proc-grade'))}. The two serving delays were drawn separately from the uniform range.`,
    },
    {
      id: 'same-seed',
      prompt: 'You run the same scenario again with seed 4242. What happens?',
      options: () => [
        { id: 'same', label: 'Exactly the same times and order' },
        { id: 'different-times', label: 'The same elements, at different times' },
        { id: 'different-elements', label: 'Different elements are affected' },
      ],
      correct: (_p, f) => [sameTimes(f.base, f.again) ? 'same' : 'different-times'],
      explain: (_p, f) => `Same seed, same trace. With seed 7 instead, the affected elements are ${JSON.stringify(affectedIds(f.base).sort()) === JSON.stringify(affectedIds(f.otherSeed).sort()) ? 'the same' : 'different'} but the times ${sameTimes(f.base, f.otherSeed) ? 'do not change' : 'change'}.`,
    },
    {
      id: 'resilient',
      prompt: 'Mark the learning management system resilient. Which elements are no longer affected? Select all.',
      multiple: true,
      options: (p) => elementOptions(p, (id) => id !== 'node-server' && id !== 'app-lms'),
      correct: (_p, f) => affectedIds(f.base).filter((id) => !affectedIds(f.resilient).includes(id) && id !== 'app-lms'),
      explain: (p, f) => {
        const saved = affectedIds(f.base).filter((id) => !affectedIds(f.resilient).includes(id) && id !== 'app-lms');
        return `${list(saved.map((id) => nameOf(p, id)))} are reached only through the system, so its resilience protects them. Hosting is still affected: it sits below the system.`;
      },
    },
  ],
  debrief: [
    'A simulation result is only as good as its assumptions; read them before the numbers.',
    'Keep the seed when you compare scenarios, so differences come from the change you made, not from chance.',
    'Resilience cuts every path that passes through an element.',
  ],
  archi: ['Archi does not simulate. Scenarios and runs stay in HEXarch; Export for Archi leaves them out and says so.'],
  sources: [SRC_HEXARCH_CONVENTION],
  practise: [
    { label: 'Simulation workspace', to: '/analyze?tab=simulation' },
    { label: 'Example: campus service outage', to: '/examples' },
  ],
});

/* ── Unit 6: publication and interchange ────────────────────────────────── */

export function exchangeModel(): Project {
  const els: El[] = [
    { id: 'proc-lend', type: 'process', name: 'Lend a book', ctx: 'business' },
    { id: 'proc-check', type: 'process', name: 'Check membership' },
    { id: 'bo-terms', type: 'business-object', name: 'Lending terms' },
    { id: 'svc-search', type: 'service', name: 'Catalogue search', ctx: 'application' },
    { id: 'fn-search', type: 'function', name: 'Search titles', ctx: 'application' },
    { id: 'role-scanner', type: 'role', name: 'Self-service scanner', ctx: 'technology' },
  ];
  const rels: Rel[] = [
    { id: 'r-check-lend', type: 'triggering', s: 'proc-check', t: 'proc-lend' },
    { id: 'r-lend-terms', type: 'access', s: 'proc-lend', t: 'bo-terms', accessMode: 'read' },
    { id: 'r-search-lend', type: 'serving', s: 'svc-search', t: 'proc-lend' },
    { id: 'r-fn-search', type: 'realization', s: 'fn-search', t: 'svc-search' },
  ];
  const p = assemble('Lesson: lending for export', 'Lesson 6 example: a small model to publish and to move into Archi.', 'Lending', els, rels);
  return {
    ...p,
    elements: { ...p.elements, 'bo-terms': { ...p.elements['bo-terms'], specialization: 'Contract', documentation: 'Loan period and fines (synthetic).' } },
    scenarios: [{ id: 'scn-lesson', name: 'Catalogue outage', type: 'impact-propagation', parameters: {}, createdAt: p.createdAt }],
  };
}

interface ExchangeFacts {
  out: Archimate3Export;
  refused: boolean;
}

const LEAVES_OUT: Record<string, { label: string; code?: string }> = {
  scenarios: { label: 'Simulation scenarios', code: 'scenarios-not-exported' },
  views: { label: 'Views (diagrams)' },
  documentation: { label: 'Documentation text' },
  specialization: { label: 'Specializations' },
};

const unit6 = define<ExchangeFacts>({
  id: 'publication-interchange',
  unit: 6,
  title: 'Publication and interchange',
  summary: 'Offline HTML publishing, the exchange format, and moving a model into Archi.',
  objectives: ['Publish a model that others can read without HEXarch', 'Explain what changes when an ArchiMate 4 model is written as 3.2', 'Prepare a model so the Archi export needs no guesses'],
  sections: [
    {
      heading: 'Publishing for readers',
      paragraphs: [
        'Publish writes one HTML file with the model, its views and an explorer, which opens from disk without a server or internet connection. You can leave out documentation and properties, and choose whether to include scenarios. HEXarch refuses to publish a model that has validation errors, so readers never get a broken model.',
      ],
    },
    {
      heading: 'The exchange format',
      paragraphs: [
        'Modelling tools exchange models through the Open Group Model Exchange File Format, an XML format with published schemas. The published schemas carry ArchiMate 3.x content, and HEXarch has no verified ArchiMate 4 exchange schema. HEXarch therefore writes ArchiMate 3.2 when it exports for Archi, and converts 3.x to ArchiMate 4 when it imports.',
      ],
    },
    {
      heading: 'From ArchiMate 4 to 3.2',
      paragraphs: [
        'Most types are the same. Common Domain types become layer types according to their domain context: a Process with the business context becomes a Business Process. Types that ArchiMate 4 removed come back when an element’s specialization names them: a Business Object specialized as “Contract” becomes a Contract. Where 3.2 has no exact type, the nearest one is used and the export dialog says so, and a Common Domain element without a context gets the business type.',
      ],
    },
  ],
  example: { build: exchangeModel, caption: 'A small lending model with one process lacking a domain context, a business object specialized as Contract, and a role with the technology context.' },
  prepare: async (p) => {
    const broken: Project = {
      ...p,
      relationships: { ...p.relationships, 'r-bad': { id: 'r-bad', type: 'composition', source: 'bo-terms', target: 'proc-lend', name: '', documentation: '', properties: [], provenance: { origin: 'user', createdAt: p.createdAt } } },
    };
    const res = await buildBundle(broken, { scope: 'full-model', includeDocumentation: true, includeProperties: true, includeScenarios: false, appVersion: 'lesson' }, p.createdAt);
    return { out: exportArchimate3(p), refused: !res.ok };
  },
  questions: [
    {
      id: 'contract',
      prompt: 'Which element does Export for Archi write as a Contract?',
      options: (p) => elementOptions(p),
      correct: (_p, f) => f.out.mappings.filter((m) => m.to === 'Contract').map((m) => m.elementId),
      explain: () => 'Lending terms is a Business Object specialized as “Contract”, a 3.2 type that ArchiMate 4 removed, so the export restores it.',
    },
    {
      id: 'assumed',
      prompt: 'Which element gets the business type only because its domain context is missing?',
      options: (p) => elementOptions(p),
      correct: (_p, f) => f.out.mappings.filter((m) => m.kind === 'defaulted').map((m) => m.elementId),
      explain: () => 'Check membership is a Process with no domain context. Setting the context in the Inspector removes the guess.',
    },
    {
      id: 'scanner',
      prompt: '“Self-service scanner” is a Role with the technology context. What does Archi get?',
      options: () => [
        { id: 'BusinessRole', label: 'Business Role' },
        { id: 'TechnologyRole', label: 'Technology Role' },
        { id: 'Node', label: 'Node' },
      ],
      correct: (_p, f) => [f.out.mappings.find((m) => m.elementId === 'role-scanner')!.to],
      explain: (_p, f) => f.out.mappings.find((m) => m.elementId === 'role-scanner')!.note,
    },
    {
      id: 'left-out',
      prompt: 'Which of these does Export for Archi leave out of this model? Select all.',
      multiple: true,
      options: () => Object.entries(LEAVES_OUT).map(([id, v]) => ({ id, label: v.label })),
      correct: (_p, f) => {
        const xml = f.out.xml ?? '';
        const out: string[] = [];
        if (f.out.issues.some((i) => i.code === LEAVES_OUT.scenarios.code)) out.push('scenarios');
        if (f.out.summary.views === 0) out.push('views');
        if (!xml.includes('Loan period and fines')) out.push('documentation');
        if (!xml.includes('propertyDefinitionRef="specialization"') && !xml.includes('xsi:type="Contract"')) out.push('specialization');
        return out;
      },
      explain: () => 'Only the scenario is left out: it is HEXarch-only. Views, documentation and specializations are written (the Contract specialization becomes the Contract type itself).',
    },
    {
      id: 'publish-errors',
      prompt: 'A model has a relationship the rules do not allow (a validation error). What does Publish HTML do?',
      options: () => [
        { id: 'refuses', label: 'Refuses, and lists the errors to fix first' },
        { id: 'warns', label: 'Publishes with a warning banner' },
        { id: 'drops', label: 'Publishes and silently drops the relationship' },
      ],
      correct: (_p, f) => [f.refused ? 'refuses' : 'warns'],
      explain: () => 'Publishing checks the model first and refuses while any error remains, so a reader never receives a model that breaks the rules.',
    },
  ],
  debrief: [
    'Publish for readers, export for tools, and keep the HEXarch backup for everything else.',
    'Before exporting for Archi, set the domain context of every Common Domain element.',
    'Read the export dialog’s list of type changes; it is what changes in Archi.',
  ],
  archi: [
    'Export for Archi downloads an .archimate file: open it in Archi 5 with File → Open… or a double-click. The exchange XML download is for other tools and Archi 4; Archi reads it only through File → Import → Model From Open Exchange File…. Run Tools → Validate Model afterwards to check the relationships against 3.2.',
    'To bring an Archi model into HEXarch, use File → Export → Model to Open Exchange File in Archi, then Projects → Import file here.',
  ],
  sources: [SRC_EXCHANGE, SRC_C260_SUMMARY, SRC_LINKED_ARCHI],
  practise: [
    { label: 'Publish workspace', to: '/publish' },
    { label: 'Projects: export for Archi', to: '/projects' },
  ],
});

/* ── Unit 7: nesting and containment ────────────────────────────────────── */

export function nestingModel(): Project {
  const els: El[] = [
    { id: 'app-portal', type: 'application-component', name: 'Customer portal' },
    { id: 'app-auth', type: 'application-component', name: 'Authentication module' },
    { id: 'fn-verify', type: 'function', name: 'Verify credentials', ctx: 'application' },
    { id: 'do-session', type: 'data-object', name: 'Session token' },
  ];
  const rels: Rel[] = [
    { id: 'r-portal-auth', type: 'composition', s: 'app-portal', t: 'app-auth' },
    { id: 'r-auth-verify', type: 'assignment', s: 'app-auth', t: 'fn-verify' },
    { id: 'r-verify-session', type: 'access', s: 'fn-verify', t: 'do-session', accessMode: 'write' },
  ];
  return assembleModel({ id: 'lesson-nesting', name: 'Lesson: nesting', description: 'Lesson 7 example: structural relationships shown by a nested layout.' }, els, rels, [
    {
      key: 'portal',
      name: 'Portal structure',
      doc: 'The module drawn inside the portal stands for a composition, the function inside the module for an assignment. The access to the session token is drawn as a line.',
      show: ['do-session'],
      nest: [
        { parent: 'app-portal', children: ['app-auth'] },
        { parent: 'app-auth', children: ['fn-verify'] },
      ],
      rows: [['app-portal'], ['do-session']],
      align: { 'do-session': 'fn-verify' },
    },
  ]);
}

const unit7 = define<null>({
  id: 'nesting-containment',
  unit: 7,
  title: 'Nesting and containment',
  summary: 'Showing a relationship by placing one construct inside another, which relationship that stands for, and how the modeler creates it.',
  objectives: ['Read a nested (box-in-box) layout as a relationship', 'Pick the relationship a nesting stands for', 'Nest, un-nest and label in the modeler'],
  sections: [
    {
      heading: 'Nesting is a relationship, not a new element',
      paragraphs: [
        'Placing one element inside another — a box in a box — is not a new kind of element. It is a shorthand for a relationship between the two, exactly the same model as drawing a line between them. ArchiMate lets a nested layout stand for any of the four structural relationships (composition, aggregation, assignment, realization) and for access.',
        'Because the nesting and the line mean the same thing, you can switch between them freely: in HEXarch, dragging a construct out of its container keeps the relationship and draws it as a line instead.',
        'Nesting pays off in larger views, where it replaces fans of lines and shows at a glance what belongs together. The case study “Running IT as a value chain” (Examples) nests the steps of each value stream in its process, the tools of each plateau in the plateau, and the servers of each site in the site.',
      ],
    },
    {
      heading: 'Which relationship a nesting means',
      paragraphs: [
        'The pair of element types decides the relationship. Two elements of the same type, or structure inside structure, nest as a composition (a part that belongs to one whole) or an aggregation (a looser grouping; a Grouping element aggregates anything). Behaviour inside active structure — a function inside a component, a process inside an actor — nests as an assignment: the structure performs the behaviour.',
        'Composition and aggregation stay within one layer and one aspect; assignment, realization and access cross between active structure, behaviour and passive structure. So a component nested in a component is a composition, but a function nested in that component is an assignment, never a composition.',
      ],
    },
    {
      heading: 'Nesting in the modeler',
      paragraphs: [
        'Drag a construct onto another and drop it inside: the modeler records the relationship the pair allows and draws the container around it. Drag it back out to un-nest; the relationship stays as a line. A container sizes itself to its children and can be enlarged to leave room for more.',
        'Double-click a connection to label it, and Alt/Option+double-click a connection to add a bendpoint. The ? button on the toolbar lists every canvas gesture.',
      ],
    },
  ],
  example: {
    build: nestingModel,
    caption: 'Authentication module is drawn inside the Customer portal: the nesting stands for a composition, a part of the portal. Verify credentials sits inside the module: an assignment, the module performs it. The function’s write access to Session token is drawn as a line.',
  },
  prepare: () => null,
  questions: [
    relationshipQuestion('nest-component', 'You drag Authentication module onto Customer portal and drop it inside. Which relationship does the nesting record?', 'app-portal', 'app-auth', ['composition']),
    relationshipQuestion('nest-function', 'You drag Verify credentials (a function) onto Authentication module (a component). Which relationship does the nesting record?', 'app-auth', 'fn-verify', ['assignment']),
    {
      id: 'un-nest',
      prompt: 'You drag a nested construct back out of its container. What happens to the relationship it stood for?',
      options: () => [
        { id: 'kept-line', label: 'It is kept and drawn as a connection line' },
        { id: 'deleted', label: 'It is deleted from the model' },
        { id: 'association', label: 'It is changed to an association' },
      ],
      correct: () => ['kept-line'],
      explain: () => 'Nesting and a drawn line are two ways to show the same relationship. Un-nesting keeps the relationship and draws it as a line, so nothing is lost.',
    },
  ],
  debrief: [
    'A nested layout is a relationship in disguise — the same model as a line, read whole-to-part from outside in.',
    'Same-type or structure-in-structure nests as composition or aggregation; behaviour in active structure nests as assignment.',
    'Drag in to nest, drag out to un-nest (the line comes back), double-click a connection to label it.',
  ],
  archi: [
    'Archi (ArchiMate 3.2) supports the same nested notation and the same relationship rules; it draws composition and aggregation with a diamond, assignment with a ball-and-line.',
    'In Archi you nest by dragging one element onto another on a view; the underlying relationship is created in the model, exactly as here.',
  ],
  sources: [SRC_C260_SUMMARY, SRC_LINKED_ARCHI, SRC_HEXARCH_MEANING],
  practise: [
    { label: 'Open the modeler', to: '/modeler' },
    { label: 'Reference: relationships', to: '/reference' },
  ],
});

export const LESSONS: LessonDef<unknown>[] = [unit1, unit2, unit3, unit4, unit5, unit6, unit7];

/** True when the selection is exactly the correct set. */
export function isCorrect(selected: string[], correct: string[]): boolean {
  return selected.length === correct.length && correct.every((c) => selected.includes(c));
}
