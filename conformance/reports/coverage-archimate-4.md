# EnterArch coverage report — ArchiMate 4

Report version 1 · inventory 4.0.0-provisional.1 · rules rules-4.0.0-provisional.1 · notation notation-4.0.0-unresolved.1

**Release gate: CLOSED** (226 blocking records)

- 58 records are unresolved (no usable source, or sources conflict).
- 168 records are provisional (public secondary evidence only; not reviewed against the licensed C260 text).
- Standards reviewer sign-off of the source-to-implementation trace is outstanding (PLAN.md 4.4 item 2).
- Distribution owner sign-off of rights and notices is outstanding (PLAN.md 4.4 item 3).

## Incomplete scope (pre-release statement)

- Edition ArchiMate 4: 0 of 226 coverage records are reviewed against the authorized specification.
- Element and relationship inventory: derived from the publisher’s public change list and secondary sources (42 element types).
- Semantic rules: EnterArch-authored provisional patterns (rules-4.0.0-provisional.1); not C260 Appendix B.
- Notation: application-drawn symbols (notation-4.0.0-unresolved.1); not compared with official figures.
- Common Domain symbols and junction rules are unresolved in public sources.
- Exchange XML: import of ArchiMate 3.x files with a provisional 3.x → 4 migration, and export as ArchiMate 3.2 for Archi, as an Archi model file or exchange XML; tested with original fixtures and the schemas, not yet opened in Archi by a test. Archi .archimate files (model version 4 and later) are read and written; older Archi files are refused.
- Not yet available: the ArchiMate 4 viewpoint catalogue (needs the licensed text); challenges filter views with EnterArch-generated views instead.
- Published files replay the impact, behaviour and migration runs the publisher includes; scenarios cannot be run inside the offline viewer.

## Summary by area

| Area | Unresolved | Provisional | Reviewed |
| --- | ---: | ---: | ---: |
| Element inventory | 0 | 42 | 0 |
| Relationship inventory | 1 | 10 | 0 |
| Junction | 1 | 0 | 0 |
| Semantic rule patterns | 2 | 56 | 0 |
| Element notation | 43 | 0 | 0 |
| Relationship notation | 11 | 0 | 0 |
| ArchiMate 3.2 → 4 mapping | 0 | 60 | 0 |
| **Total** | 58 | 168 | 0 |

## Capabilities and evidence

| Capability | Module | Status | Evidence |
| --- | --- | --- | --- |
| ArchiMate 4 provisional inventory (42 element types, 11 relationships) with per-record status and sources — Provisional: not reviewed against the licensed C260 text. | Core | partial | `packages/archimate-core/test/core.test.ts`<br>`packages/conformance/test/conformance.test.ts` |
| Transactional edit history: one undo reverts a combined graph and view change | Core | available | `packages/archimate-core/test/core.test.ts` |
| Remove from view keeps the concept; delete from model cascades with an impact preview | Core | available | `packages/archimate-core/test/core.test.ts` |
| One rule engine for palette, connect menus, validation, import and publish — EnterArch-authored provisional patterns, not Appendix B. | Validator | partial | `packages/archimate-rules/test/rules.test.ts` |
| Errors, warnings, recommendations and info with repairs; commits refused on new Errors | Validator | available | `packages/archimate-rules/test/rules.test.ts` |
| Single notation registry and pure SVG scene shared by editor, viewer and export — Symbols unresolved until compared with official figures. | Renderer | partial | `packages/archimate-renderer/test/renderer.test.ts` |
| React Flow modeler: palette drop, rule-filtered keyboard connection, undo/redo, autosave and reopen after reload | Modeler | available | `tests/e2e/studio-slice.spec.ts` |
| Rendering-to-publishing slice: example → modeler → worker simulation → results → offline HTML opened with networking blocked | Studio | available | `tests/e2e/studio-slice.spec.ts`<br>`tests/e2e/offline-publish.spec.ts` |
| Local IndexedDB storage with revisions, optimistic concurrency and last-valid recovery | Repository | available | `packages/repository/test/repository.test.ts` |
| Native project backup and staged restore | Repository | available | `packages/repository/test/repository.test.ts` |
| Domain × aspect matrix, domain view, relationship matrix with CSV, and view filters that explain hidden items | MultiView | available | `packages/archimate-views/test/views.test.ts`<br>`packages/archimate-views/test/filter.test.ts`<br>`packages/archimate-views/test/matrix.test.ts`<br>`tests/e2e/explorer.spec.ts` |
| Generated views: catalogue of saved queries and layouts, resolved live, explained per element, saved or turned into editable views — EnterArch-generated catalogue only; the C260 example viewpoints need the licensed text. | MultiView | partial | `packages/archimate-views/test/query.test.ts`<br>`packages/archimate-views/test/catalogue.test.ts`<br>`tests/e2e/explorer.spec.ts` |
| Deterministic domain-band, layered, tree and grid layout; arrange as one undoable command | MultiView | available | `packages/archimate-views/test/layout.test.ts`<br>`tests/e2e/explorer.spec.ts` |
| Connections that would run through an element are routed around it with right-angled bends (arrange, generated views, on request); connections are drawn above elements — Views with more than 1,500 elements are not routed, and very large views may leave some connections unrouted (a fixed work limit); the Modeler says how many. | MultiView | available | `packages/archimate-views/test/route.test.ts`<br>`apps/studio/src/examples/examples.test.ts`<br>`tests/e2e/routing.spec.ts` |
| Directional reachability with explicit traversal policy, paths, cycles and bottleneck candidates | Analysis | available | `packages/analysis/test/reach.test.ts`<br>`packages/analysis/test/metrics.test.ts` |
| Property metrics and heatmap with method, thresholds, units and unknown values; architecture-state comparison — State membership is an EnterArch convention (plateau composes or aggregates the element), shown next to results. | Analysis | available | `packages/analysis/test/properties.test.ts`<br>`packages/analysis/test/states.test.ts`<br>`tests/e2e/explorer.spec.ts` |
| Drill-through from matrices, bands, results and analysis to the elements, propagation paths and the Modeler | Results | available | `tests/e2e/explorer.spec.ts`<br>`tests/e2e/studio-slice.spec.ts` |
| Deterministic discrete-event impact propagation with seed, trace and run provenance | Simulation | available | `packages/simulation/test/engine.test.ts`<br>`packages/simulation/test/params-csv.test.ts` |
| Behaviour mode: ordered event trace over triggering and flow with explicit split, join and tie-break rules — Token semantics are EnterArch conventions stated with each run, not normative ArchiMate semantics. | Simulation | available | `packages/simulation/test/behaviour.test.ts`<br>`apps/studio/src/examples/examples.test.ts` |
| Migration mode: plateau order, work-package schedule, critical path, transition rules and conflicts — Plateau membership and the default transition rule are EnterArch conventions stated with each run. | Simulation | available | `packages/simulation/test/migration.test.ts`<br>`apps/studio/src/examples/examples.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| Monte Carlo risk mode: seeded sampling, quantiles, exceedance, convergence and per-element shares, checked against analytic baselines | Simulation | available | `packages/simulation/test/risk.test.ts`<br>`apps/studio/src/examples/examples.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| Capacity mode: discrete-event queueing with utilization, backlog, latency and a conservation check, checked against queueing formulas | Simulation | available | `packages/simulation/test/capacity.test.ts`<br>`apps/studio/src/examples/examples.test.ts` |
| Scenario editor and result views for all five modes, run in a worker with progress, cancel, conventions, charts with tables and CSV | Results | available | `tests/e2e/phase5.spec.ts`<br>`tests/e2e/studio-slice.spec.ts` |
| Revision comparison: field-level model differences in project history and between runs on different snapshots | Results | available | `packages/archimate-core/test/diff.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| Single-file offline HTML with safe embedding, redaction and validation gate | Publisher | available | `packages/publisher/test/publisher.test.ts`<br>`packages/publisher/test/read.test.ts`<br>`tests/e2e/offline-publish.spec.ts` |
| Opt-in run records in published files, scoped to the published content, replayed on the views in the offline viewer with the same replay code as Studio — Impact, behaviour and migration runs replay; risk and capacity runs show their results only. Running scenarios inside the viewer is not included. | Publisher | partial | `packages/simulation/test/replay.test.ts`<br>`packages/publisher/test/publisher.test.ts`<br>`tests/e2e/offline-publish.spec.ts`<br>`tests/e2e/phase7-publish.spec.ts` |
| Sharing presets (full model, stakeholder views, names only, analysis handover); custom settings named as such and remembered per project | Publisher | available | `packages/publisher/test/publisher.test.ts`<br>`tests/e2e/phase7-publish.spec.ts` |
| Guided example: campus service outage (starter and completed, with scenario) | Examples | available | `apps/studio/src/examples/examples.test.ts` |
| Four further guided examples, one per simulation mode, each with a checked expected outcome | Examples | available | `apps/studio/src/examples/examples.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| Open Group exchange format (3.1 schemas): hardened parse, preview, original file kept; export of ArchiMate 4 projects as 3.2 content for Archi with every type change listed — Export writes ArchiMate 3.2 types (no ArchiMate 4 exchange schema exists to target) and follows the structure Archi 5 reads; it has not yet been imported into Archi by a test. XSDs are fetched locally by npm run fetch:xsd and pinned by SHA-256. Tested with original fixtures only. | Interchange | partial | `packages/io/test/exchange.test.ts`<br>`packages/io/test/xsd.test.ts`<br>`packages/io/test/dom-parser.test.ts`<br>`packages/io/test/export3.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| Seeded fixture profiles S, M, L and XL (up to 10,000 elements, 20,000 relationships and a 1,021-node view) built only from relationships the rules permit; npm run perf times 17 core operations on them — S, M and L are unit-tested for zero Error diagnostics and identical output per seed; XL is used by the perf harness only. Timings are informative and not asserted in npm test. | Conformance | available | `packages/fixtures/test/fixtures.test.ts`<br>`tests/e2e/large-model.spec.ts`<br>`conformance/perf-report.md` |
| Import of Archi model files (.archimate, model version 4.0.0 and later, plain XML or zip archive) through the same reviewed 3.x → 4 migration as exchange XML — Nested bounds, default sizes (-1) and centre-offset bendpoints are converted as Archi’s exchange exporter does. Sketch and canvas views, images, colours and fonts are left out with a listed issue. Tested with original fixtures; Archi’s format is not a published standard. | Interchange | partial | `packages/io/test/archi.test.ts`<br>`packages/io/test/archi-write.test.ts`<br>`tests/e2e/archi-import.spec.ts` |
| Export as an Archi model file (.archimate, Archi 5 model version 5.0.0) that opens with File → Open…, written from the same 3.2 mapping as the exchange export — Archi’s format is not a published standard. Folder types, access-type values, junction types, profiles and the model version were read from Archi 5.12’s own model package; no test opens the file in Archi yet (scripts/archi-import-check.sh does, with a local Archi). | Interchange | partial | `packages/io/test/archi-write.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| ArchiMate 3.x → 4 migration: per-item preview and decisions, live destination validation, recorded origin and losses — Mappings follow the provisional 3.2 → 4 table, not the licensed C260 migration guidance. | Interchange | partial | `packages/io/test/migrate.test.ts`<br>`tests/e2e/phase5.spec.ts` |
| Six formative challenge types (selection, connect from/to, model repair, view filtering, impact interpretation, scenario comparison): legality first, then the task, equivalent valid answers accepted, retry without changing any project — Checked against EnterArch’s provisional rules. View filtering uses EnterArch-generated views, not the C260 viewpoints. | Challenges | available | `apps/studio/src/challenges/challenges.test.ts`<br>`tests/e2e/phase6-challenges.spec.ts`<br>`tests/e2e/studio-slice.spec.ts` |
| Six lesson units: explanation with sources, validated canvas example (opens as a copy), activity with engine-computed answers, debrief and Archi (3.2) notes — Explanations are EnterArch wording on the provisional inventory; not reviewed against the licensed specification. | Learn | partial | `apps/studio/src/learn/lessons.test.ts`<br>`tests/e2e/phase6-learn.spec.ts` |
| Reference element types list their ArchiMate 3.2 (Archi) names and the lessons that use them | Reference | available | `packages/io/test/export3.test.ts`<br>`apps/studio/src/learn/lessons.test.ts` |

## Records

| Area | Id | Name | Status | Sources |
| --- | --- | --- | --- | ---: |
| Element inventory | `role` | Role | provisional | 5 |
| Element inventory | `collaboration` | Collaboration | provisional | 5 |
| Element inventory | `process` | Process | provisional | 5 |
| Element inventory | `function` | Function | provisional | 5 |
| Element inventory | `event` | Event | provisional | 5 |
| Element inventory | `service` | Service | provisional | 5 |
| Element inventory | `path` | Path | provisional | 3 |
| Element inventory | `grouping` | Grouping | provisional | 3 |
| Element inventory | `location` | Location | provisional | 3 |
| Element inventory | `resource` | Resource | provisional | 3 |
| Element inventory | `capability` | Capability | provisional | 3 |
| Element inventory | `value-stream` | Value Stream | provisional | 3 |
| Element inventory | `course-of-action` | Course of Action | provisional | 3 |
| Element inventory | `business-actor` | Business Actor | provisional | 3 |
| Element inventory | `business-interface` | Business Interface | provisional | 3 |
| Element inventory | `business-object` | Business Object | provisional | 3 |
| Element inventory | `product` | Product | provisional | 3 |
| Element inventory | `application-component` | Application Component | provisional | 3 |
| Element inventory | `application-interface` | Application Interface | provisional | 3 |
| Element inventory | `data-object` | Data Object | provisional | 3 |
| Element inventory | `node` | Node | provisional | 3 |
| Element inventory | `device` | Device | provisional | 3 |
| Element inventory | `system-software` | System Software | provisional | 3 |
| Element inventory | `technology-interface` | Technology Interface | provisional | 3 |
| Element inventory | `communication-network` | Communication Network | provisional | 3 |
| Element inventory | `artifact` | Artifact | provisional | 3 |
| Element inventory | `equipment` | Equipment | provisional | 3 |
| Element inventory | `facility` | Facility | provisional | 3 |
| Element inventory | `distribution-network` | Distribution Network | provisional | 3 |
| Element inventory | `material` | Material | provisional | 3 |
| Element inventory | `stakeholder` | Stakeholder | provisional | 3 |
| Element inventory | `driver` | Driver | provisional | 3 |
| Element inventory | `assessment` | Assessment | provisional | 3 |
| Element inventory | `goal` | Goal | provisional | 3 |
| Element inventory | `outcome` | Outcome | provisional | 3 |
| Element inventory | `principle` | Principle | provisional | 3 |
| Element inventory | `requirement` | Requirement | provisional | 3 |
| Element inventory | `meaning` | Meaning | provisional | 3 |
| Element inventory | `value` | Value | provisional | 3 |
| Element inventory | `work-package` | Work Package | provisional | 3 |
| Element inventory | `deliverable` | Deliverable | provisional | 3 |
| Element inventory | `plateau` | Plateau | provisional | 3 |
| Relationship inventory | `composition` | Composition | unresolved | 3 |
| Relationship inventory | `aggregation` | Aggregation | provisional | 3 |
| Relationship inventory | `assignment` | Assignment | provisional | 3 |
| Relationship inventory | `realization` | Realization | provisional | 3 |
| Relationship inventory | `serving` | Serving | provisional | 3 |
| Relationship inventory | `access` | Access | provisional | 3 |
| Relationship inventory | `influence` | Influence | provisional | 3 |
| Relationship inventory | `triggering` | Triggering | provisional | 3 |
| Relationship inventory | `flow` | Flow | provisional | 3 |
| Relationship inventory | `specialization` | Specialization | provisional | 3 |
| Relationship inventory | `association` | Association | provisional | 3 |
| Junction | `junction` | Junction (And / Or) | unresolved | 1 |
| Semantic rule patterns | `A4-S01` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S02` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S03` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S04` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S05` | aggregation (direct) | provisional | 3 |
| Semantic rule patterns | `A4-S06` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S07` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S08` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S09` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S10` | aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-S11` | composition, aggregation (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A01` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A02` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A03` | assignment (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-A04` | assignment (direct) | provisional | 3 |
| Semantic rule patterns | `A4-A05` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A06` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A07` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A08` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A09` | assignment (direct) | provisional | 2 |
| Semantic rule patterns | `A4-A10` | assignment (direct) | unresolved | 3 |
| Semantic rule patterns | `A4-R01` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R02` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R03` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R04` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R05` | realization (direct) | provisional | 3 |
| Semantic rule patterns | `A4-R06` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R07` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R08` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R09` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R10` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R11` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R12` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R13` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R14` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R15` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-R16` | realization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-V01` | serving (direct) | provisional | 2 |
| Semantic rule patterns | `A4-V02` | serving (direct) | provisional | 2 |
| Semantic rule patterns | `A4-V03` | serving (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-V04` | serving (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-V05` | serving (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-V06` | serving (direct) | provisional | 2 |
| Semantic rule patterns | `A4-C01` | access (direct) | provisional | 2 |
| Semantic rule patterns | `A4-C02` | access (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-N01` | influence (direct) | provisional | 2 |
| Semantic rule patterns | `A4-N02` | influence (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-T01` | triggering (direct) | provisional | 2 |
| Semantic rule patterns | `A4-T02` | triggering (direct) | provisional | 2 |
| Semantic rule patterns | `A4-T03` | triggering (direct) | provisional | 2 |
| Semantic rule patterns | `A4-T04` | triggering, flow (direct) | provisional | 2 |
| Semantic rule patterns | `A4-T05` | triggering, flow (direct) | provisional | 2 |
| Semantic rule patterns | `A4-T06` | triggering (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-F01` | flow (direct) | provisional | 2 |
| Semantic rule patterns | `A4-F02` | flow (derived-eligible) | provisional | 2 |
| Semantic rule patterns | `A4-X01` | specialization (direct) | provisional | 2 |
| Semantic rule patterns | `A4-O01` | association (direct) | provisional | 2 |
| Semantic rule patterns | `A4-J01` | assignment, realization, serving, access, influence, triggering, flow, association (direct) | unresolved | 1 |
| Element notation | `role` | rect outline, role glyph | unresolved | 2 |
| Element notation | `collaboration` | rect outline, collaboration glyph | unresolved | 2 |
| Element notation | `process` | rounded outline, process glyph | unresolved | 2 |
| Element notation | `function` | rounded outline, function glyph | unresolved | 2 |
| Element notation | `event` | rounded outline, event glyph | unresolved | 2 |
| Element notation | `service` | rounded outline, service glyph | unresolved | 2 |
| Element notation | `path` | rect outline, path glyph | unresolved | 2 |
| Element notation | `grouping` | grouping outline, none glyph | unresolved | 1 |
| Element notation | `location` | rect outline, location glyph | unresolved | 1 |
| Element notation | `resource` | rect outline, resource glyph | unresolved | 1 |
| Element notation | `capability` | rounded outline, capability glyph | unresolved | 1 |
| Element notation | `value-stream` | rounded outline, value-stream glyph | unresolved | 1 |
| Element notation | `course-of-action` | rounded outline, course-of-action glyph | unresolved | 1 |
| Element notation | `business-actor` | rect outline, actor glyph | unresolved | 1 |
| Element notation | `business-interface` | rect outline, interface glyph | unresolved | 1 |
| Element notation | `business-object` | object outline, none glyph | unresolved | 1 |
| Element notation | `product` | product outline, none glyph | unresolved | 1 |
| Element notation | `application-component` | rect outline, component glyph | unresolved | 1 |
| Element notation | `application-interface` | rect outline, interface glyph | unresolved | 1 |
| Element notation | `data-object` | object outline, none glyph | unresolved | 1 |
| Element notation | `node` | rect outline, node glyph | unresolved | 1 |
| Element notation | `device` | rect outline, device glyph | unresolved | 1 |
| Element notation | `system-software` | rect outline, system-software glyph | unresolved | 1 |
| Element notation | `technology-interface` | rect outline, interface glyph | unresolved | 1 |
| Element notation | `communication-network` | rect outline, network glyph | unresolved | 1 |
| Element notation | `artifact` | rect outline, artifact glyph | unresolved | 1 |
| Element notation | `equipment` | rect outline, equipment glyph | unresolved | 1 |
| Element notation | `facility` | rect outline, facility glyph | unresolved | 1 |
| Element notation | `distribution-network` | rect outline, distribution-network glyph | unresolved | 1 |
| Element notation | `material` | rect outline, material glyph | unresolved | 1 |
| Element notation | `stakeholder` | chamfered outline, stakeholder glyph | unresolved | 1 |
| Element notation | `driver` | chamfered outline, driver glyph | unresolved | 1 |
| Element notation | `assessment` | chamfered outline, assessment glyph | unresolved | 1 |
| Element notation | `goal` | chamfered outline, goal glyph | unresolved | 1 |
| Element notation | `outcome` | chamfered outline, outcome glyph | unresolved | 1 |
| Element notation | `principle` | chamfered outline, principle glyph | unresolved | 1 |
| Element notation | `requirement` | chamfered outline, requirement glyph | unresolved | 1 |
| Element notation | `meaning` | chamfered outline, meaning glyph | unresolved | 1 |
| Element notation | `value` | chamfered outline, value glyph | unresolved | 1 |
| Element notation | `work-package` | rounded outline, work-package glyph | unresolved | 1 |
| Element notation | `deliverable` | deliverable outline, none glyph | unresolved | 1 |
| Element notation | `plateau` | rect outline, plateau glyph | unresolved | 1 |
| Element notation | `junction` | junction outline, none glyph | unresolved | 1 |
| Relationship notation | `composition` | solid, diamond-filled → none | unresolved | 1 |
| Relationship notation | `aggregation` | solid, diamond-open → none | unresolved | 1 |
| Relationship notation | `assignment` | solid, dot → arrow-filled | unresolved | 1 |
| Relationship notation | `realization` | dash 6 4, none → triangle-open | unresolved | 1 |
| Relationship notation | `serving` | solid, none → arrow-open | unresolved | 1 |
| Relationship notation | `access` | dash 2 3, none → arrow-small-open | unresolved | 1 |
| Relationship notation | `influence` | dash 6 4, none → arrow-open | unresolved | 1 |
| Relationship notation | `triggering` | solid, none → arrow-filled | unresolved | 1 |
| Relationship notation | `flow` | dash 9 4, none → arrow-filled | unresolved | 1 |
| Relationship notation | `specialization` | solid, none → triangle-open | unresolved | 1 |
| Relationship notation | `association` | solid, none → none | unresolved | 1 |
| ArchiMate 3.2 → 4 mapping | `business-actor` | same → business-actor | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-interface` | same → business-interface | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-object` | same → business-object | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `product` | same → product | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-component` | same → application-component | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-interface` | same → application-interface | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `data-object` | same → data-object | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `node` | same → node | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `device` | same → device | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `system-software` | same → system-software | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `technology-interface` | same → technology-interface | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `communication-network` | same → communication-network | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `artifact` | same → artifact | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `equipment` | same → equipment | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `facility` | same → facility | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `distribution-network` | same → distribution-network | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `material` | same → material | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `stakeholder` | same → stakeholder | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `driver` | same → driver | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `assessment` | same → assessment | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `goal` | same → goal | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `outcome` | same → outcome | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `principle` | same → principle | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `requirement` | same → requirement | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `meaning` | same → meaning | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `value` | same → value | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `resource` | same → resource | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `capability` | same → capability | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `value-stream` | same → value-stream | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `course-of-action` | same → course-of-action | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `work-package` | same → work-package | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `deliverable` | same → deliverable | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `plateau` | same → plateau | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `grouping` | same → grouping | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `location` | same → location | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-role` | merged → role | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-collaboration` | merged → collaboration | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-collaboration` | merged → collaboration | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `technology-collaboration` | merged → collaboration | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-process` | merged → process | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-function` | merged → function | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-event` | merged → event | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-service` | merged → service | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-process` | merged → process | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-function` | merged → function | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-event` | merged → event | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `application-service` | merged → service | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `technology-process` | merged → process | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `technology-function` | merged → function | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `technology-event` | merged → event | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `technology-service` | merged → service | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `implementation-event` | merged → event | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `path` | moved → path | provisional | 1 |
| ArchiMate 3.2 → 4 mapping | `business-interaction` | removed | provisional | 3 |
| ArchiMate 3.2 → 4 mapping | `application-interaction` | removed | provisional | 3 |
| ArchiMate 3.2 → 4 mapping | `technology-interaction` | removed | provisional | 3 |
| ArchiMate 3.2 → 4 mapping | `constraint` | removed | provisional | 3 |
| ArchiMate 3.2 → 4 mapping | `contract` | removed | provisional | 3 |
| ArchiMate 3.2 → 4 mapping | `gap` | removed | provisional | 3 |
| ArchiMate 3.2 → 4 mapping | `representation` | removed | provisional | 3 |
