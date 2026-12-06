<p align="center">
  <img src="apps/studio/public/icon.svg" alt="" width="96" height="96" />
</p>

<h1 align="center">HEXarch</h1>

<p align="center">
  <strong>Enterprise Architecture Studio</strong><br />
  <em>Model complexity. Design clarity.</em>
</p>

HEXarch is an interactive modeling and learning environment for ArchiMate® 4: modelling, analysis, simulation and offline publishing in the browser. It runs locally: projects are stored in the browser (IndexedDB), and a model can be published as a single HTML file that opens from disk without a server or network.

> **Pre-release: incomplete scope.** The ArchiMate 4 (C260) inventory, rules and notation in this build come from public sources and are **not reviewed against the licensed specification**. Every record carries a review status. The P0 release gate (PLAN.md 4.4) is closed, and the app, the published files and `npm run coverage:report` all say so. This build makes no conformance claim; do not present it as conformant.

> **Non-profit, for education only.** HEXarch is a non-profit project made solely for teaching and learning enterprise architecture modelling. It is not sold or offered as a commercial product or service. It has not been tested against the licensed ArchiMate® specification or certified by The Open Group, and it is not intended for production use.

## Quick start

```sh
npm install
npm run dev          # builds the offline viewer template, then starts Studio on http://localhost:5180
```

Open **Examples → Campus service outage → View completed** for a guided model (four more examples cover the other simulation modes; six larger industry case studies follow them). From there you can:

1. run its scenario (**Simulation → Run simulation**),
2. inspect the run (**Results**), and
3. publish it (**Publish → Publish HTML**).

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the viewer template, then Studio (`apps/studio/dist`, static) |
| `npm run typecheck` | Type-checks every workspace |
| `npm test` | Runs unit and integration tests (Vitest) |
| `npm run e2e` | Runs Playwright: Studio workflows, a large-model editing check, offline publishing and replay over `file://` with networking blocked, and dragging and resizing on the canvas in WebKit (Safari's engine) as well as Chromium |
| `npm run fetch:xsd` | Downloads the Open Group exchange-format 3.1 XSDs into `conformance/cache/` (not committed) and checks their SHA-256; the schema-validation tests skip without them |
| `npm run perf` | Times the core operations on the S, M, L and XL fixture profiles and writes `conformance/perf-report.{json,md}` (about a minute; not part of `npm test`) |
| `npm run coverage:report` | Writes `conformance/reports/coverage-archimate-4.{json,md}` and checks capability evidence. Add `-- --gate` to fail while the release gate is closed. |

You need Node 22 or later. For `npm run e2e`, install the browsers once with `npx playwright install chromium webkit`.

## Deploying

Studio builds to static files and needs no server: projects stay in each visitor's browser.

- **Netlify:** `netlify.toml` runs `npm run build` (the viewer template, then Studio) and publishes `apps/studio/dist`. Node comes from `.nvmrc`. Studio uses hash routes (`#/modeler`), so there are no redirect rules. The file also sets basic security headers and long caching for the hashed files in `assets/`.
- **Other hosts:** serve `apps/studio/dist` as it is. Paths are relative, so a subfolder works too.

A public site shows the same notices as a local build: pre-release status, no conformance claim, and non-profit educational use.

## What works in this build

Each item below is backed by tests listed in `packages/conformance` (`CAPABILITIES`), and the coverage script fails if a listed test file is missing. These capabilities exist; for the ArchiMate content they rest on, see the next section.

- **Modeler:**
  - React Flow canvas with a palette drawn from the notation registry.
  - Connect menus filtered by the rule engine, plus "why not?" explanations.
  - Keyboard connection dialog; Add-related suggestions.
  - Bendpoints and snap to grid.
  - Deterministic arrange (domain bands, layered, tree or grid) as one undoable step; locked elements keep their place.
    - Domain bands keep aspect order and place connected elements side by side, lined up with related elements in other bands.
    - Arrange routes connections that would run through an element around it with right-angled bends; "Route connections around elements" does the same in a view you laid out by hand, without moving anything.
    - Connections are drawn above elements, as in Archi, so a line never hides behind a box. Views exported for Archi keep these bends.
  - One toolbar ribbon with the project name, edition, revision and save state; collapsible palette and resizable, collapsible inspector.
  - Remove from view vs delete from model (with impact preview).
  - Transactional undo/redo.
  - Validation with repairs. Edits that would add Errors are refused.
- **Repository:**
  - IndexedDB revisions, autosave and optimistic concurrency.
  - Cross-tab conflict banner; recovery to the last valid revision.
  - Native backup with staged restore; revision history with a field-level comparison of any revision with the current model.
- **Views (Explorer):**
  - Generated views: a catalogue of 13 HEXarch-generated views (domains, network, capability map, motivation, landscapes, services, organization, information, migration, dependency and impact trees, architecture state).
    - Each is a saved query plus a layout, resolved against the current model and explained element by element.
    - Can be saved as a definition or turned into an editable view.
    - Not the C260 example viewpoints, which need the licensed text.
  - Domain view with isolate, collapse, cross-domain-only and dependency expansion.
  - Domain × aspect projection and type coverage.
  - Property heatmap: method, thresholds, units and unknown values shown, with a table of the same data.
  - Relationship matrix filtered by domain and type, with CSV export.
  - Architecture-state comparison between two plateaus.
  - Every cell, band and row drills through to the elements behind it and on to the Modeler.
  - Canvas filter in the Modeler: domain, text, property, architecture state and dependency depth. It hides items without changing the view and says why each is hidden.
- **Analysis:**
  - Directional reachability under explicit traversal policies, with supporting paths, cycles, candidate bottlenecks and orphans.
  - Property metrics; architecture-state membership under a stated convention.
- **Simulation:** five modes, each run in a cancellable Web Worker on an immutable snapshot:
  - Impact propagation: deterministic discrete-event spread with seeded delays and resilient elements.
  - Behaviour: an ordered event trace over triggering and flow, with explicit split, join and tie-break rules.
  - Migration: plateau order, work-package schedule, critical path, transition rules and conflicts.
  - Monte Carlo risk: seeded sampling, quantiles, exceedance and convergence, tested against analytic baselines.
  - Capacity: queueing through a chain of stations with utilization, backlog, latency and a conservation check, tested against queueing formulas.
  - Each run record stores the snapshot hash, parameters, engine version, seed, trace or samples summary, and the conventions the engine applied. The semantics are HEXarch conventions, stated with every run, not normative ArchiMate semantics.
- **Results:**
  - Provenance, conventions, metrics and per-mode views: affected elements, activations, schedules, loss distributions and station tables, each chart with a table of its data.
  - Replay on any view, timelines, and run-to-run comparison of parameters and metrics. Runs on different model revisions also show the model differences.
  - Sortable, filterable tables; the propagation path of any affected element, shown in the replay or the Modeler.
  - CSV and JSON export.
- **Publish:**
  - One self-contained HTML file with a strict content security policy and a single hashed inline script.
  - Hostile text is escaped safely.
  - Redaction options; refusal while the model has validation errors.
  - Sharing presets: *Full model*, *Stakeholder views* (chosen views, no properties), *Names only* (no documentation or properties) and *Analysis handover* (with scenarios and the run records you pick). Changing a switch shows *Custom settings*; the last settings are remembered per project.
  - Run records are opt-in. In a selected-views publication, runs that mention anything outside the selection are left out and listed. The file's **Runs** tab shows each run's provenance and results and replays impact, behaviour and migration runs on the views, with the same replay code as Studio.
  - License notices embedded in the file.
- **Interchange:**
  - Import of ArchiMate 3.x models from Open Group exchange XML (**Projects → Import file**): a hardened parser (no DTDs or entities, size and depth limits), a preview of every element and relationship mapping, decisions for removed or merged types, and validation of the migrated model after each decision. Commit is blocked while it has errors.
  - Import of Archi models (`.archimate`, Archi 4 and 5) through the same button and preview, without exporting from Archi first. Plain files and Archi's zip archives (models with images) are read. Folders, elements, relationships with access type, influence strength and direction, specializations, junctions and views come across; shapes nested inside other shapes keep their position in the view, and bendpoints are placed as Archi's own exchange export places them. Sketch and canvas views, images, colours and fonts are left out and listed in the read report. Models saved by Archi 3 or earlier (ArchiMate 2) are refused with a note to open and save them in a current Archi first.
  - The project records where it came from: file name, SHA-256, decisions and the items not carried over. The original file can be downloaded from the preview.
  - Exchange models round-trip: parse, serialize, schema-valid against the pinned 3.1 XSDs, parse again unchanged.
  - **Export for Archi** (Projects list, or the Modeler's Export menu) writes a project as ArchiMate 3.2 in two forms. The main download is an Archi model file (`<name>.archimate`, Archi 5 model version 5.0.0) that opens with *File → Open…* or a double-click. The second is Open Group exchange XML (`<name>.exchange.xml`) for Archi 4 and other tools; Archi reads it only through *File → Import → Model From Open Exchange File…*, and *File → Open* fails on it with “Package with uri 'http://www.opengroup.org/xsd/archimate/3.0/' not found”. Common Domain types become layer types by domain context (Process with the application context → Application Process); types an import converted come back from their specialization (Contract, Gap…); the dialog lists every type change before download. The Inspector shows each element's 3.2 name, and palette tooltips list the 3.2 names a type can take.
  - `sh scripts/archi-import-check.sh <Archi executable> <file>` opens an `.archimate` file or imports an exchange `.xml` file with Archi's command line, to check that Archi accepts it.
- **Learn:** seven lessons (notation and concepts, relationships and viewpoints, cross-domain modelling, analysis, simulation assumptions, publication and interchange, nesting and containment). Each has an explanation with sources, an example that passes validation and opens as the learner's own copy, an activity whose answers are computed by the rule, analysis, simulation and export code, a debrief, and notes for continuing in Archi (ArchiMate 3.2). Progress is kept in the browser.
- **Reference:** inventory (with each type's ArchiMate 3.2 name in Archi and the lessons that use it), 43 × 43 relationship matrix, rule patterns, 3.2 → 4 mapping, coverage by status, capabilities and sources.
- **Examples and challenges:** five guided examples, one per simulation mode, each with a checked expected outcome. Six IT-industry case studies (online retail on microservices, core banking modernisation, security operations and incident response, running IT as a value chain, DevOps from commit to customer, platform engineering), each with 140 to 235 elements, 14 to 22 views, saved generated views and five or six scenarios with checked expected outcomes; together they use every simulation mode, and four of them use all five. The views are laid out by hand the way they would be drawn in Archi, and many use nested (box-in-box) notation in place of lines for composition, aggregation, assignment and realization. All example content is original and synthetic. Six challenge types (31 tasks): selection, connect from/to, model repair, view filtering, impact interpretation and scenario comparison. Rule legality is checked first, then the task; equivalent valid answers are accepted; every answer that depends on the rules or an engine is computed, not typed in; retrying never changes a project.

## What is not done

- **Licensed C260 review.** Status of the 226 coverage records:

  | Area | Status |
  | --- | --- |
  | 42 element types | provisional |
  | 11 relationship types | provisional, except composition, which is unresolved because sources conflict |
  | Rule patterns | 56 provisional, 2 unresolved |
  | Notation | all unresolved |
  | Junction | unresolved |

  The rules are HEXarch-authored patterns, **not** C260 Appendix B.
- **Interchange:** Import and export (exchange XML and Archi `.archimate` files) are tested with original fixtures, the schemas and Archi 5.12's format names, and an exported `.archimate` file has been opened in Archi 5 by hand, but no automated test opens files in Archi; Archi files older than model version 4 (ArchiMate 2) are refused. HEXarch has no ArchiMate 3.2 rule set, so exported relationships are not checked against 3.2; Archi's validator lists any it does not allow. The 3.x → 4 mappings are provisional.
- **Content:** lesson explanations are HEXarch's own wording on the provisional inventory and have not been reviewed against the licensed specification.
- **Sign-offs:** the standards reviewer and distribution owner have not signed off (see `conformance/rights-inventory.md`).

## Repository layout

```
apps/studio            Studio (Vite + React + React Flow)
apps/viewer            Offline viewer, built into dist/viewer-template.html
packages/archimate-core      Edition inventories, model schema (Zod), operations, history, hashing
packages/archimate-rules     Rule engine, validator, modelling assistant
packages/archimate-notation  Notation registry, glyphs, themes
packages/archimate-renderer  Shared scene + SVG primitives (React and string adapters)
packages/archimate-views     Projections, filters, queries, layout, generated-view catalogue, matrices
packages/analysis            Reachability, metrics, traversal policies, states, property metrics
packages/simulation          Five scenario engines, distributions, run records, CSV, shared run replay
packages/io                  Exchange XML and Archi .archimate read/write, 3.x → 4 migration plan and apply
packages/repository          IndexedDB storage, revisions, backup
packages/publisher           Bundle scoping/redaction and HTML assembly
packages/conformance         Coverage manifest, release gate, capability evidence
packages/fixtures            Seeded fixture profiles S, M, L and XL for tests and `npm run perf`
packages/ui                  Design tokens and component CSS (STYLE.md)
conformance/                 Reports, fixture manifest, rights inventory, performance report
scripts/                     Viewer inliner, coverage report, performance harness, XSD download, Archi import check
tests/e2e                    Playwright end-to-end tests
tests/fixtures               Original exchange XML and Archi files for the import tests
```

### Design rules

- **One notation registry and one rule engine everywhere.** The editor, palette, validator, import, publish, viewer and SVG export all call the same packages.
- **Scenarios are versioned overlays.** They are stored in `project.scenarios`, outside the semantic graph. Run records refer to the model by snapshot hash.
- **Every edition, rule and notation record carries a status and sources.** A record counts as `reviewed` only with a specification locator.

## Sources used for the provisional inventory

Facts only (concept names, removals, merges). No specification prose or figures are reproduced.

- The Open Group, ArchiMate 4 Specification (C260), catalogue page and public change list: <https://publications.opengroup.org/c260>
- Bizzdesign, “ArchiMate 4 Specification: What Changed from Version 3.2?”: <https://bizzdesign.com/blog/archimate-4-changes>
- Linked.Archi, “ArchiMate 3.2 vs 4”: <https://meta.linked.archi/docs/guide/archimate/archimate-3.2-vs-4.0/>
- Visual Paradigm, “ArchiMate 4 Support” release note: <https://updates.visual-paradigm.com/releases/visual-paradigm-archimate-4-support/>

## License and trademarks

HEXarch is released under the [MIT License](LICENSE). The license covers HEXarch's own code and content only; it grants no rights to The Open Group's ArchiMate specification or trademarks.

ArchiMate® is a registered trademark of The Open Group. HEXarch is not affiliated with or endorsed by The Open Group.
