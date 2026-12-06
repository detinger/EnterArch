# HEXarch — PLAN.md

> Product and engineering specification. Pair with [STYLE.md](STYLE.md). ArchiMate visual and semantic conformance is P0 and blocks every public release.

# 1. Executive Product Brief

## 1.1 Identity and purpose

HEXarch is a browser-based workspace for enterprise architecture modelling, analysis, simulation, and teaching. Build one architecture repository, explore it through synchronized views, test explicit scenarios, and publish the full model as one interactive offline HTML file.

**Core cycle** · Create or import → validate → model with guidance → explore across views → analyse and simulate → publish.

## 1.2 Methodology boundaries

- **Default authoring edition** · ArchiMate 4, The Open Group document C260, adopted and published 27 April 2026. C260 supersedes C226 (3.2). The prior conversation’s 3.2 examples inform UX only. New projects use 4. Legacy 3.2 preservation and migration use separately reviewed compatibility rules. [Official publication record](https://publications.opengroup.org/c260)
- Pure ArchiMate concept and relationship model. Exclude BPMN notation, engines, dependencies, and interchange. Implement command history, context actions, and simulation controls in HEXarch.
- Analytical metrics, scenarios, execution conventions, workspace state, and projections are HEXarch features. Persist them outside the standard semantic graph. Label their assumptions and effects wherever presented.
- Product conformance is an internal, edition-specific release decision. Formal certification and brand approval follow The Open Group’s program if pursued. [Tool certification register](https://training.opengroup.org/tool-register/archimate/)

## 1.3 Product navigation

Overview · Projects · Modeler · Views · Analysis · Simulation · Results · Publish · Learn · Examples · Challenges · Reference. Keep view tabs and cross-project navigation distinct. Each project opens at its last view.

# 2. Functional Modules

## 2.1 Module A — Visual ArchiMate Modeler (React Flow)

Support palette/search, context actions, create/reuse, editing and documentation, connection authoring, reconnect, waypoints, lasso and multi-select, clipboard, keyboard operations, zoom, snap to grid, manual and automatic layout. Separate “Remove from view” from “Delete from model”. Preview impacted views and references before global deletion or type changes. Undo both graph and view changes as a single transaction when the action affects both.

Use custom React Flow nodes/edges backed by the central SVG primitive registry. Use the same primitives in all graph views, previews, learning, reference, print and publisher. Create on empty drop only after the user chooses the proposed construct and relationship. Cancel without leaving partial model/view objects.

## 2.2 Module B — Repository and Interchange

Import into a staging snapshot with schema/version detection, ID and reference checks, semantic validation and a loss report for unsupported constructs, properties, geometry, views and extensions. Invalid or unknown data remains available for repair and original-file download. Publish and editing commits require a valid graph. Preserve round-trippable opaque extension data as inert, bounded data where safe.

Pin each XML adapter to a verified schema and test fixture. Treat model-only and diagram-capable interchange as explicit capabilities. Use Open Group Model Exchange XML where edition/schema support is verified. For 3.2, verify the supported subset against C19C-era XSDs and actual tool fixtures, and keep native Archi .archimate support as a separate compatibility adapter with its own loss report. A current ArchiMate 4 exchange schema and coverage were not established in this review. HEXarch JSON and standalone HTML must support the complete C260 model regardless. Disable XML export for unverified edition/schema combinations.

Migrate 3.2 with a preview based on C260’s change appendix and edition-specific tests. Preserve the source snapshot. Surface ambiguous and removed types, changed relationships and layout consequences for review. Require destination validation before committing a new edition.

## 2.3 Module C — Validator, Modeling Assistant and Architecture Inspector

The edition rules package supplies an ordered source × relationship × target lookup with qualifiers and provenance. Preserve all distinctions in the official tables and apply contextual rules for direct and derived relations, endpoint categories including relationships where allowed, direction, relationship attributes, junctions, nesting and multiplicity. Distinguish derived eligibility, verified derivation with supporting path, and potential derivation per the applicable rule. Evaluate derived results separately from asserted data and require explicit, valid commits to persist any relationship.

| Interaction | Feedback and action |
| --- | --- |
| Select an element | Offer “Add”, “Connect from”, “Connect to” and “Explain”, with valid types and useful next steps |
| Drag or initiate connection by keyboard | Mark compatible endpoints and spell out direction; explain excluded targets on demand |
| Drop on an existing endpoint | Show only valid types and options for that exact endpoint pair; revalidate before commit |
| Drop on empty space | Offer valid construct–relationship combinations; preview and commit atomically |
| Select a relationship | Explain meaning, source, target, arrow interpretation, properties and rule citation |
| Search palette | Match title, aliases, meaning, domain/layer, aspect and purpose |
| Rename, delete or create a view | Offer naming hints, impact preview, or suitable viewpoint templates |

Guided mode adds inline next steps and examples. Standard mode keeps autocomplete and contextual help. Expert mode emphasizes shortcuts and space. Every mode enforces the same rules. Rank candidates deterministically using context and viewpoint relevance after semantic filtering. Distinguish **Error**, **Warning**, **Recommendation** and **Info**. Resolve each message to source rule, affected items and a concrete repair when available.

Construct reference entries include edition, source pointer, reviewed definition or licensed quotation, plain-language meaning, official representation variants, examples, likely confusions, usage, generated incoming/outgoing options, related constructs and supported HEXarch simulation use. Use local rule-based knowledge for first release.

## 2.4 Module D — MultiView Engine

Use one model with stable concept IDs. Manual views store occurrences and layout, generated views store queries and layout options, analytical views project revision-bound results. Update shared names and properties everywhere while preserving per-view geometry. Keep multiple occurrences of a concept identifiable. Support view tabs, docked panels, splits, maximize, saved arrangements and synchronized selection. Explore detachable windows after single-window state synchronization is stable.

| View | Purpose |
| --- | --- |
| Freeform and custom viewpoints | Stakeholder concerns, manually composed diagrams and reusable filters |
| Layer / Domain | Collapse, isolate, switch orientation, show cross-domain edges and expand dependencies |
| Dimension | Framework, model inventory, coverage and metrics modes |
| Graph, relationship matrix and dependency tree | Full network, adjacency and directional exploration |
| Capability, Motivation, Application Landscape and Technology Landscape | Portfolio and intent projections |
| Service, Organization and Information | Providers/consumers, responsibilities and information access |
| Migration, Timeline, Heatmap, Impact and Simulation | States, schedules, metrics, affected paths and scenario results |

Use the official edition vocabulary. ArchiMate 4’s framework reference follows its domain-based depiction; the domain × aspect table is a HEXarch exploration affordance. Use the official 3.2 framework classification for 3.2 compatibility. Resolve Common Domain constructs through edition-aware classification and explicitly declared instance context. Support unclassified items and repeated contextual appearances without inflating distinct-element counts.

Filter by construct and relationship type, domain/layer, aspect, properties, tags, architecture state and dependency depth. Explain whether filtering hides a relationship or its endpoint. Implement deterministic layout with manual locks and explicit apply/undo. Identify official example viewpoints and HEXarch-generated views by source and purpose.

## 2.5 Module E — Architecture Analysis

Provide directional reachability, upstream/downstream paths, impact and dependency, coverage, orphan detection, candidate bottlenecks, portfolio heatmaps and architecture-state comparison. Choose graph traversal rules per question, define how junctions and relationship types are interpreted, and make inclusion of derived paths explicit. Flag unknown metric values, report cycles and traversal cutoffs, and link findings to stable IDs and supporting paths. Keep metric units, thresholds and sources visible. Never persist an inferred dependency as an asserted model relationship through analysis alone.

## 2.6 Module F — Simulation and Job Management

Run scenario jobs in a TypeScript engine independent of React Flow. Store typed parameter overlays keyed by model revision and concept IDs. Use deterministic event ordering, bounded traversal/time/queue sizes, seeded random sampling, progress, cancellation, pause/step/replay, and explicit termination reasons. A run records model hash, engine version, rule profile, parameters, seed, units, clock and event trace. Editing a model marks older runs as tied to their original snapshot.

| Mode | Explicit inputs | Evidence / benchmark |
| --- | --- | --- |
| Impact propagation | Disruption seeds, eligible traversal, delays and stopping rules | Affected paths and timestamps; chain, diamond and cycle |
| Behaviour | Eligible triggers/flows, delays, branch rules and event limits | Ordered event trace; fan-out, joins and equal-time tie-breaking |
| Migration | Plateau selection, dated work and dependencies, transition conditions | State timeline, prerequisites and conflicts; ordered transition fixture |
| Monte Carlo risk | Distributions, dependence assumptions, sample budget and seed | Quantiles, exceedance, uncertainty and convergence; analytic baseline |
| Capacity and resources | Demand, units, capacity, queues and scheduling disciplines | Utilization, backlog, latency and throughput; conservation and simple queue checks |

Use ArchiMate constructs appropriate to the edition. Model migration progress and gaps as scenario comparisons where the edition lacks a corresponding construct. Require user-defined semantics for ambiguous behaviour. Show scenario conventions alongside outputs.

## 2.7 Module G — Results Studio and Reporting

Run provenance → summary metrics → charts/tables → supporting paths and event trace. Compare scenarios and architecture states on a compatible revision, or expose revision differences before comparison. Provide sortable/filterable tables, copyable rows, CSV data, SVG/PNG figures and print layouts. Preserve units, denominators, seeds, filters and uncertainty in exported results.

## 2.8 Module H — Architecture Explorer

Make Domain/Layer and Dimension views the signature composition. Clicking a cell reveals its matching elements and selectable paths. Synchronize selection with the diagram, reports and inspector. Provide legends and accessible tables. Coverage shows observed counts and the chosen denominator. Analysis overlays show metric source, units, scale and missing values.

## 2.9 Module I — Architecture Publisher

Default **Full model** packages all valid semantic data, saved views, generated-view definitions, documentation, and embedded model assets. Offer a separately named scoped export with a preview of included records/assets and explicit redactions. Keep scenario/replay payloads opt-in and disclose their inclusion. Assemble one .html file from a separate Vite viewer build, embedding code, CSS, versioned data, assets and notices. No runtime network, directory, installation, login, server or editor requirement.

The read-only viewer supports view navigation, search by construct and ID, pan, zoom, fit, filters, element and relationship inspectors, documentation, layer/domain and dimension exploration, and dark mode. Include optional replay and local scenario execution where certified by the offline test matrix. Preserve widgets’ labels and visual semantics across editor and viewer.

Use safe JSON embedding, escaped text, allowlisted or sanitized rich documentation, no user-supplied executable markup, no external asset fetches, and a tested restrictive content policy. Revalidate the snapshot before assembly and verify the included asset manifest and license notices. Treat all embedded records as readable by recipients. Test double-click opening over file:// from a clean directory with networking disabled in target browsers, including script-like text and closed-script delimiters in labels and documentation.

## 2.10 Module J — Five Guided Example Projects

Ship original editable Architecture Lab examples with a brief, starter and completed models, expected checks, a runnable scenario and a publish walkthrough. Use campus service outage, admissions workflow, cloud migration, supplier risk and enrolment capacity to cover the five scenario types. Provide compact deterministic fixtures for assessment alongside larger examples for exploration.

The larger examples are six IT-industry case studies (online retail platform, core banking modernisation, security operations and incident response, running IT as a value chain, DevOps from commit to customer, platform engineering). Each has every domain from motivation to implementation and migration, ten or more views that together show every element and relationship (a nested element shows the relationship its nesting stands for), saved generated views and several scenarios. Every scenario has an expected outcome that `apps/studio/src/examples/examples.test.ts` checks, and risk means are compared with an analytic value.

## 2.11 Module K — Learn

Sequence seven units from notation and concepts, through relationships and viewpoints, cross-domain modelling, analysis, simulation assumptions, publication/interchange, and nesting and containment. Each lesson includes a sourced explanation, verified canvas example, activity and debrief. Open examples as independent project copies.

## 2.12 Module L — Challenges and Formative Assessment

Include selection, connect-from/to, model repair, viewpoint filtering, impact interpretation and scenario comparison. Validate standard legality first, then task objectives against the edition rules. Accept equivalent valid solutions where the learning objective permits. Explain outcomes and let learners retry without overwriting their project.

## 2.13 Module M — Projects, History, Comparison and Sharing

Save revisioned IndexedDB snapshots and autosave transactionally. Support project duplication, native backup/restore, checkpoints, side-by-side comparison and publisher sharing. Keep pending writes visible, recover the last complete revision after failure, and detect concurrent tab writes before overwriting. Preserve IDs across revisions and report unresolved references during restore.

# 3. Technical Architecture

## 3.1 Recommended stack

React, TypeScript, Vite, @xyflow/react, Dockview for docking, a worker-friendly layout engine such as ELK, IndexedDB, schema validation with Zod, Vitest and Playwright. React Flow and Vite publish MIT-licensed source. Validate pinned dependency licenses, notices and browser support at lockfile selection. Probe custom SVG geometry, relationship-on-relationship anchors, offline bundling, large model interaction and docking before locking the architecture.

## 3.2 Architectural boundaries

Core, rules and repository are UI-independent. Editor commands use the same rules as import, the assistant and publisher. Renderer consumes canonical view projections and the notation registry. Analysis/simulation consumes immutable snapshots in cancellable workers. Viewer depends on read-only projection, renderer and inspection APIs. Persist no captured React Flow state as the model interchange contract.

## 3.3 Canonical model and result contracts

| Contract | Required fields |
| --- | --- |
| Project | Schema version, language edition, rules/notation revisions, graph, view catalogue, scenario references |
| Element / junction | Stable ID, edition type, name, documentation, typed properties and edition-governed attributes |
| Relationship | Stable ID, type, typed source/target references, edition-specific qualifiers, provenance |
| View | ID, kind, query/viewpoint, occurrences, local geometry, routes, representation variant and settings |
| Scenario | Snapshot reference, scenario type, parameter overlay, event/graph policy, seed policy |
| Result | Snapshot hash, engine/config versions, inputs, warnings, metrics with units, trace and termination status |
| Publish bundle | Bundle schema version, snapshot/revision, included content, asset/notice manifest and renderer revision |

Represent semantic references separately from occurrence references. Preserve and validate any edition-sanctioned endpoint kinds, qualifiers and multiplicities. Apply deterministic schema migrations with atomic commits. Keep unsupported fields visible in compatibility reports.

## 3.4 Backend API contract

Initial editor, worker jobs and publisher operate locally. If shared storage is added, use revision-aware project reads/writes and authenticated project access. Reuse snapshot validation, enforce optimistic concurrency and preserve the local export contract.

## 3.5 Suggested repository

- apps/studio and apps/viewer
- packages/archimate-core, rules, notation, renderer, repository, editor, assistant, knowledge
- packages/archimate-views, layout, analysis, simulation, publisher, io, ui
- content/lessons, examples and challenges
- tests/fixtures, conformance, interoperability and e2e

## 3.6 Deployment: local, Netlify, Railway

Vite dev/build and static Netlify deployment are the initial paths. Railway is optional for future shared APIs. Keep bundling per target reproducible, pin dependencies, and verify hosted and offline flows independently.

# 4. Standards Conformance and Testing

## 4.1 Test pyramid

- Exhaustive inventory coverage and ordered pair matrix tests from independently reviewed expectations. Check valid and forbidden directions, every variant/qualifier, junction arity/type rules, nesting, endpoint exceptions, multiplicity and derivation.
- Vector structural assertions for silhouettes, glyph placement, paths, terminal end identity, fill, dashes and clipping. Compare raster baselines in both themes and across scaling, routing, thumbnails, print, and HTML. Human reviewers compare against authorized official source figures. Generated snapshots alone cannot establish conformity.
- Integration tests for import, native round trip, version migration, concurrent revisions, history, shared selections, viewer parity and deterministic jobs. End-to-end test a multi-view model through editing, analysis, simulation and offline publishing.

## 4.2 Minimum reference fixtures

| Fixture | Source and expected verification |
| --- | --- |
| C260 notation inventory | Applicable element/relationship chapters and notation summary. One reviewed case per primitive and permitted variant, with source figure and rights status |
| C260 semantics | Relationship chapter and normative Appendix B. Independently transcribed expected cases, including exceptional and qualified cases |
| Migration | C226 and C260 change guidance. Source model with removed/merged concepts and altered relationships. Verify unresolved cases require review |
| XML interop | Authorized XSDs and exchange snippets, plus original synthetic models. Verify positive/negative schema cases and semantic/layout round trip against a pinned Archi version where supported |
| Case study | ArchiSurance and ArchiMetal as edition-specific candidate integration examples. Record precise revision and permission before copying. Use original synthetic examples where rights or lineage remain unclear |
| Publishing & simulation | Original fixtures for junctions, alternate symbols, cross-view reuse, Unicode/long labels, invalid imports, offline assets, cycles and analytic scenario benchmarks |

The Open Group catalogue lists the [File Format Test Model (Y190M)](https://publications.opengroup.org/more-categories/archimate-models/y190m), [ArchiSurance exchange model (Y194M)](https://publications.opengroup.org/more-categories/archimate-models/y194m), and [ArchiMetal exchange model (Y164M)](https://publications.opengroup.org/more-categories/archimate-models/y164m). Use these to investigate legacy interoperation. Their catalogue entries establish provenance, while the actual downloads, file-level terms and edition coverage remain Phase 0 checks. [Official model catalogue](https://publications.opengroup.org/more-categories/archimate-models)

The fixture manifest records ID, edition, source/document revision, locator, acquisition date, checksum, expected outcomes, review status, license and permitted distribution. Maintain private or human-reviewed source records only within the governing terms. Public tests use cleared artifacts or original fixtures.

## 4.3 Standards and license review

Public C260 metadata, release status and edition changes were verified 4 December 2026. Acquire the full applicable specification under appropriate terms during Phase 0. Review errata and annotate actual figure/table locators before approval. The publisher lists member access, a 90-day evaluation license that prohibits redistribution of the documentation, a perpetual internal non-commercial license, and an annual commercial license. Obtain applicable implementation, commercial, redistribution and branding terms for the intended distribution; a 90-day evaluation download is not the shipping rights record. Respect source restrictions when choosing tools and review workflows. [C260](https://publications.opengroup.org/c260) · [Evaluation edition](https://publications.opengroup.org/i260)

Archi’s source repository identifies an MIT software license. Validate per-file notices for any reused code or assets. The case-study model repositories need separate file-level checks; a publicly visible model or image carries no automatic redistribution approval. Keep the specification, XSDs, reference art, prose, case-study files, fonts, runtime dependencies and exported notices in the rights inventory. Seek written clarification for intended uses that the license evidence leaves unresolved. [Archi source and license](https://github.com/archimatetool/archi) · [ArchiSurance model](https://github.com/archimate-models/archisurance) · [Archi model collection](https://github.com/archimatetool/ArchiModels)

## 4.4 Definition of done — P0 release gate

1. A versioned coverage report has zero unresolved entries for the full advertised edition. Strict visual scope includes all official primitives, alternative representations, relationship ends/lines and applicable qualifiers. Semantic scope includes every ordered pair and all contextual rule branches.
2. Standards reviewer signs the source-to-implementation trace and fixture review. CI passes the independent semantic and visual suites and the cross-surface parity checks. Any known official visual or semantic mismatch blocks release.
3. Distribution owner signs off rights and notices for the app, fixtures and exported viewer. Unapproved work remains internal only where permitted.
4. Supported workflows pass end to end, including last-valid recovery, synchronized views, open-offline publishing, scenario benchmarks, input accessibility and reduced motion.
5. Pre-release builds name their incomplete scope. Compatibility editions and third-party exchange support receive separate evidence before being advertised.

# 5. Development Roadmap

| Phase | Deliverable and exit criterion |
| --- | --- |
| 0 — Foundation | License/full-source access, C260 inventory and fixture manifest, SVG/React Flow spike, initial exchange probe |
| 1 — Design system and editor | Shared theme and renderer, atomic edit history and local persistence, evidence on representative high-risk primitives |
| 2 — Repository and validator | Complete versioned rule matrix, contextual checks, staged imports, shared validation across edit, assist, import and publish |
| 3 — First complete vertical slice | Guided editing, synchronized domain/dimension projections, reproducible impact run, offline full-model HTML |
| 4 — Mature views and analysis | Full view catalogue, filters, layout, relationship matrix and result drill-through |
| 5 — Scenario engines and exchange | Five verified modes, revision comparison, supported XML round-trips and 3.2 migration |
| 6 — Examples and education | Five original projects, lessons, formative challenges and reference coverage |
| 7 — Advanced workflows | Publisher replay, sharing presets, performance tuning and larger fixture profiles |
| 8 — Production hardening | All P0 sign-offs, offline browser matrix, accessibility and reproducible release build |

# 6. Development Agents

## 6.1 Suggested responsibilities

Standards and provenance · SVG renderer and editing · repository and exchange · assistant and knowledge · views and analysis · simulation and results · publisher and learning · test/release infrastructure.

## 6.2 Agent collaboration rules

Land shared contracts first. Require source-linked review for notation and edition-rule changes. Keep an independently verified expected outcome for each changed rule. Record losses explicitly in migrations and imports. Resolve source conflicts with the standards owner before release.

## 6.3 Master implementation brief

> Build HEXarch following PLAN.md and STYLE.md. Start with the licensed C260 review, coverage manifest and one validated rendering-to-publishing slice. Implement the full edition inventory from the approved sources. Reuse one notation registry and rule engine everywhere. Keep scenario semantics in a versioned overlay and require evidence for each advertised capability.

# 7. References and Verification Sources

- [The Open Group — ArchiMate 4 Specification, C260](https://publications.opengroup.org/c260) and [ArchiMate 3.2 Specification, C226](https://publications.opengroup.org/c226).
- [The Open Group — C260 evaluation edition](https://publications.opengroup.org/i260) and [standards catalogue](https://publications.opengroup.org/standards/archimate).
- [The Open Group — exam edition information](https://help.opengroup.org/hc/en-us/articles/32115890396562-ArchiMate-Certification-Exam-Q-As). Certification edition and language publication status are distinct.
- [Archi exchange documentation](https://www.archimatetool.com/downloads/archi/Archi%20User%20Guide.pdf) and [3.1 model XSD in Archi’s repository](https://github.com/archimatetool/archi/blob/master/org.opengroup.archimate.xmlexchange/xsd/archimate3_Model.xsd) are interoperability evidence.
- [React Flow upstream](https://github.com/xyflow/xyflow) and [Vite upstream](https://github.com/vitejs/vite).
- SEM Lab PLAN.md and STYLE.md, local project copies, supply document structure and interface design tokens.
