# Rights inventory

PLAN.md 4.3 and 4.4 item 3. This file lists every item whose rights must be cleared before distribution, and its status as of 4 December 2026. The **distribution owner has not signed off** (`SIGN_OFFS.distributionOwner = false` in `packages/conformance/src/index.ts`). Until they do, EnterArch is internal pre-release software.

## Standards material

| Item | Status | Notes |
| --- | --- | --- |
| ArchiMate 4 Specification (The Open Group C260) | **Not acquired** | The publisher's options include member access, a 90-day evaluation licence (no redistribution) and internal or commercial licences. Choose one that fits the intended distribution. The catalogue page restricts automated (AI) processing, so only the facts in its public change list were recorded: concept names, removals and merges. All prose in EnterArch is original. |
| C260 figures and notation summary | **Not used** | Every symbol is drawn by EnterArch and marked `unresolved` until a reviewer compares it with the official figures under licence. |
| C260 Appendix B (relationship tables) | **Not used** | The rules are EnterArch-authored patterns marked `provisional`; they are not transcriptions. |
| ArchiMate Model Exchange File Format 3.1 XSDs (`archimate3_Model.xsd`, `archimate3_View.xsd`, `archimate3_Diagram.xsd`, public at https://www.opengroup.org/xsd/archimate/3.1/) | **Fetched locally, not distributed** | `npm run fetch:xsd` downloads them into `conformance/cache/xsd/3.1/` (gitignored) and refuses any file whose SHA-256 differs from the pins in `packages/io/src/schema-pin.ts` (also in `conformance/fixtures/manifest.json`). Used only for local `xmllint` validation in `packages/io/test/xsd.test.ts`. The files carry no redistribution grant and their terms are **unverified**: do not commit, bundle or publish them. Status provisional. |
| W3C `xml.xsd` (https://www.w3.org/2001/xml.xsd, imported by the exchange XSDs) | **Fetched locally, not distributed** | Fetched and pinned with the exchange XSDs and resolved through a local XML catalog so validation runs with `--nonet`. W3C licence terms not reviewed for this use. |
| ArchiMate 3.2 Specification (C226) | **Not reproduced** | The 60-type list and the mapping record type names only, from implementer knowledge. They are marked as derived and provisional. |
| “ArchiMate” and The Open Group marks | **Unreviewed** | The product uses the name only to describe what the software works with. Branding terms still need review. |

## Case studies and fixtures

| Item | Status | Notes |
| --- | --- | --- |
| ArchiSurance, ArchiMetal, Y190M test model | **Not used** | Their file-level terms need checking before any of them is copied (PLAN.md 4.2). |
| Campus service outage example | Original | Written for EnterArch. |
| Test fixtures (`packages/*/test`, `tests/e2e`) | Original | Synthetic. |
| Exchange-format fixtures (`tests/fixtures/exchange/`, including the test extension schema `ext/enterarch-test-extension.xsd`) | Original | Synthetic models written for EnterArch; not copied or derived from Open Group, Archi or case-study files. Type and attribute names follow the exchange-format vocabulary. |

## Software bundled into the exported offline viewer

Each exported HTML file embeds these packages. `scripts/inline-viewer.mjs` embeds their licence texts in the file's notices block, generated from `apps/viewer/dist/bundled-packages.json`.

| Package | Version | Licence |
| --- | --- | --- |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| scheduler | 0.28.0 | MIT |
| lucide-react | 1.72.0 | ISC |
| zod | 4.6.7 | MIT |
| rolldown (runtime helper only) | 1.2.19 | MIT |

## Studio runtime dependencies

| Package | Version | Licence |
| --- | --- | --- |
| react, react-dom, scheduler | 19.3.1 / 0.28.0 | MIT |
| @xyflow/react, @xyflow/system | 12.12.1 / 0.0.84 | MIT. The React Flow attribution stays visible, as its maintainers ask of users without a Pro subscription. |
| d3-zoom, d3-drag, d3-selection, d3-interpolate, d3-transition, d3-dispatch, d3-color, d3-timer | 3.x | ISC |
| d3-ease | 3.0.2 | BSD-3-Clause |
| classcat | 5.0.5 | MIT |
| zustand | 5.1.0 | MIT |
| react-router, react-router-dom | 7.18.5 | MIT |
| cookie, set-cookie-parser (via react-router) | 1.1.1 / 2.7.3 | MIT |
| use-sync-external-store | 1.7.0 | MIT |
| lucide-react | 1.72.0 | ISC |
| zod | 4.6.7 | MIT |

The Studio build does not yet ship a generated notices file. **Open item:** produce one in the Studio build, as is already done for the viewer.

## Fonts

The style stack names Inter, IBM Plex and JetBrains Mono, with system fallbacks. **No font files are bundled.** Text uses fonts already installed on the user's system. If fonts are bundled later, add their OFL notices here.
