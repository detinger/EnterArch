# HEXarch — STYLE.md

> Interface and notation specification. Pair with [PLAN.md](PLAN.md). ArchiMate 4 (C260) is the default authoring edition. The notation gate applies to every surface and takes precedence over interface styling. This guide inherits the SEM Lab interface system from the local project copy.

## 1. Character and principles

Use a compact research and learning workspace with cool gray surfaces, quiet borders, blue actions, sparse orange emphasis and crisp outline icons. Keep the model and its evidence central. Use the same visual language across editing, learning, analysis and publishing. Place explanations next to the relevant action, keep motion restrained, and give both themes complete treatment.

The SEM Lab tokens govern the interface and analytical charts. ArchiMate notation has its own versioned renderer and reviewed styling rules. Preserve shape, glyph, stroke, routing semantics and terminal treatment when any UI state changes.

## 2. Color tokens

Use semantic CSS variables throughout components. Keep palette values in a central theme layer. A token's role stays the same when its value changes between themes.

### Surfaces and text

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--bg` | `#f4f6f9` | `#0f141b` | Application background |
| `--bg-elevated` | `#ffffff` | `#171e27` | Navigation, cards, controls, dialogs |
| `--bg-subtle` | `#eef1f5` | `#1c2430` | Quiet grouping, table headers, neutral fills |
| `--bg-sunken` | `#e6eaf0` | `#121821` | Recessed tracks, such as progress bars |
| `--bg-hover` | `#e9eef5` | `#233042` | Hovered rows and controls |
| `--border` | `#d6dce5` | `#2b3645` | Default 1px dividers and outlines |
| `--border-strong` | `#b7c1cf` | `#3b4a5e` | Stronger outlines and hover borders |
| `--text` | `#17202c` | `#e6ebf1` | Main content and headings |
| `--text-muted` | `#4b5867` | `#b2bdcb` | Descriptions, labels, inactive navigation |
| `--text-subtle` | `#6b7787` | `#8a97a8` | Metadata, hints, secondary annotations |
| `--text-on-primary` | `#ffffff` | `#0b1520` | Text and icons on solid primary fills |

### Brand and interaction

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--primary` | `#1f5f8b` | `#5aa7d8` | Main actions, links, focus borders, selection |
| `--primary-hover` | `#184d72` | `#7ab9e3` | Solid primary button hover |
| `--primary-soft` | `#e3eef7` | `#16314a` | Selected navigation, controls, explanatory panels |
| `--primary-strong` | `#123b59` | `#a8d3ef` | Emphasized text within primary-tinted content |
| `--brand` | `#3e9686` | `#5bb5a4` | Product mark and the “HEX” of the wordmark only; never for actions or state |
| `--accent` | `#d9822b` | `#f0a457` | Special actions, active simulation, achievements |
| `--accent-soft` | `#fbeedd` | `#3a2a17` | Soft accent badges |

Solid accent buttons and analysis banners use dark text `#1d1205` in both themes. Do not assume every saturated background takes white text.

### Semantic feedback

| Role | Foreground light / dark | Soft background light / dark | Use |
| --- | --- | --- | --- |
| Error | `#c0392b` / `#f2776a` | `#fbe9e7` / `#3b1d1a` | Failure, invalid input, destructive action |
| Warning | `#b7791f` / `#e8b45a` | `#fdf3dc` / `#3a2d14` | Caution, incomplete state, potential problem |
| Recommendation | `#2b6cb0` / `#79b2ec` | `#e6f0fa` / `#172a40` | Advice, explanation, suggested improvement |
| Info | `#5a6779` / `#a3afbf` | `#eef1f5` / `#1f2833` | Neutral information and metadata |
| Success | `#2f855a` / `#6fcf97` | `#e3f4ea` / `#16301f` | Completion, correct answers, improved outcomes |

Tokens follow `--error` / `--error-soft`, `--warning` / `--warning-soft`, and the same pattern for the other roles. Informational **callouts** deliberately use the blue recommendation palette; neutral information **badges** use the gray info palette.

Pair semantic colors with readable labels or recognizable icons. Define whether a metric change is favorable for the specific analysis.

## 3. Typography

```css
--font-sans: 'Inter', 'IBM Plex Sans', system-ui, -apple-system,
  'Segoe UI', Roboto, sans-serif;
--font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace,
  SFMono-Regular, Menlo, monospace;
```

Use these fallback stacks locally. Any self-hosted font files, weights and redistribution notices must be cleared for both app and offline viewer.

| Element | Size | Weight | Other properties |
| --- | --- | --- | --- |
| Body | 14px | 400 | Line height 1.5 |
| Home hero heading | 32px | 650 | Tracking `-0.02em` |
| Page heading / h1 | 26px | 650 | Tracking `-0.01em` |
| Section heading / h2 | 20px | 650 | Tracking `-0.01em` |
| Card heading / h3 | 16px | 650 | Tracking `-0.01em` |
| Subheading / h4 | 14px | 650 | Tracking `-0.01em` |
| Dialog heading | 17px | 650 | No bottom margin |
| Hero description | 15px | 400 | Muted text |
| Compact content / table body | 13px | 400 | Also used in side panels |
| Field label / table heading | 12px | 600 | Muted text |
| Hint | 12px | 400 | Subtle text |
| Small metadata / badge | 11px | 400 / 650 | Keep secondary |
| KPI value | 22px | 700 | Tracking `-0.02em`, tabular numerals |
| Eyebrow | 12px | 600 | Uppercase, tracking `0.08em`, primary color |
| Navigation group label | 11px | 400 | Uppercase, tracking `0.06em` |

Headings use line height 1.25 and bottom margin `0.5em`. Paragraphs use bottom margin `0.75em`. Body text remains sentence case; uppercase is reserved for short group labels and eyebrows.

Use monospace for code, identifiers, traces, and keyboard shortcuts. Inline `code` and `kbd` are `0.92em`. Use `font-variant-numeric: tabular-nums` for metrics, numeric table columns, zoom values, and comparisons. Explanatory prose is limited to `76ch`; page-header descriptions to `72ch`.

## 4. Spacing, shape, and elevation

The inherited spacing scale applies to HEXarch interface components.

| Spacing | Typical use |
| --- | --- |
| 2–4px | Tight internal grouping, badge gaps, adjacent toolbar controls |
| 6px | Icon-to-label gaps, compact list gaps |
| 8px | Standard row gaps, small control padding |
| 10–12px | Form grids, compact surface padding, field separation |
| 14–16px | Panel padding, standard stacks and card-grid gaps |
| 18px | Default card and dialog-body padding |
| 20–24px | Page-header separation, larger layout gaps |
| 28–32px | Desktop page inset and hero spacing |
| 40–48px | Page bottom breathing room |

Expose recurring values as tokens and preserve the original proportions.

| Token / shape | Value | Use |
| --- | --- | --- |
| `--radius-sm` | 6px | Buttons, inputs, tabs' surrounding surfaces, callouts, menus |
| `--radius` | 10px | Cards, KPI tiles, grouped content |
| `--radius-lg` | 14px | Dialogs |
| Small local radius | 4px | Keyboard keys, focus outline shape, chart bar ends |
| Pill radius | 999px | Badges, chips, progress tracks, lesson steps |

| Token | Light | Dark |
| --- | --- | --- |
| `--shadow-sm` | `0 1px 2px rgba(16, 24, 40, 0.06)` | Same as light |
| `--shadow` | `0 2px 8px rgba(16, 24, 40, 0.08), 0 1px 2px rgba(16, 24, 40, 0.06)` | `0 2px 10px rgba(0, 0, 0, 0.45)` |
| `--shadow-lg` | `0 12px 32px rgba(16, 24, 40, 0.16)` | `0 16px 40px rgba(0, 0, 0, 0.6)` |
| `--focus-ring` | `0 0 0 3px rgba(31, 95, 139, 0.35)` | `0 0 0 3px rgba(90, 167, 216, 0.45)` |

Use a 1px border for most surface separation. Cards have the smallest shadow; hovered linked cards and toasts use the medium shadow; menus and dialogs use the large shadow.

## 5. Layout and responsive behavior

### Application shell

- Full-height shell with a left navigation column and a flexible main region.
- Expanded navigation is `232px`; collapsed navigation is `64px`.
- Brand row and workspace toolbar share a `56px` height token. The toolbar can grow when controls wrap.
- Navigation uses an elevated background and a right border. Group headings organize related tasks; utility actions sit at the bottom.
- Navigation links use `8px 10px` padding, a `10px` icon gap, and a `6px` radius. Selection uses primary text on a primary-soft background.
- Standard pages scroll inside the main region, with `28px 32px 48px` padding. Narrow pages are centered with a maximum width of `1080px`.
- Page headers place a title and description on the left and actions on the right, with wrapping and a `16px` gap.

### Page compositions

| Composition | Structure |
| --- | --- |
| Overview | Header → action or workflow cards → recent work / progress |
| Card collection | Auto-fill columns, minimum `260px`, `16px` gaps |
| ArchiMate Modeler | Toolbar → flexible React Flow canvas + `420px` inspector, collapsible construct palette |
| Analysis configuration | `380px` configuration column + flexible results, `20px` gap |
| Reference content | `280px` sticky index + flexible article, `24px` gap |
| Results | Run provenance → summary cards → tabs → traces and tables → supporting paths |
| Architecture Explorer | Domain or dimension controls → large projection → evidence table/inspector |
| Repository | Import → staged model and compatibility diagnostics → commit |
| Examples | Model preview and learning objectives → open in a project copy |

Use `minmax(0, 1fr)`, `min-width: 0`, and `min-height: 0` in flexible workspaces so wide content and nested scrolling do not force the shell to expand.

### Inherited breakpoint targets

| Maximum viewport width | Adaptation |
| --- | --- |
| 1100px | Inspector narrows to `340px`; configuration/results layout becomes one column |
| 960px | Two-column home hero becomes one column |
| 900px | Two- and three-column utility grids become one column; reference index moves above content |
| 820px | Sidebar becomes a horizontal, scrollable navigation row; labels and group headings are hidden; page padding becomes `18px 16px 40px`; inspector moves below the canvas |

At the smallest modeler breakpoint, canvas and inspector rows should be defined as `minmax(320px, 1fr)` and `minmax(280px, 45vh)`. This is a dense research-workspace layout. **Transfer recommendation:** check HEXarch's smallest supported screen and scrolling behavior instead of assuming these minimum heights fit every phone.

## 6. Component recipes

### Buttons and inputs

| Component | Geometry and treatment |
| --- | --- |
| Default button | `34px` high, `0 12px` padding, `6px` gap and radius, 1px border, elevated fill, weight 550 |
| Small button | `28px` high, `0 8px` padding, 13px text |
| Icon button | Square `34px`; small version `28px` |
| Primary button | Primary fill and border, text-on-primary foreground |
| Secondary button | Default bordered button; hover uses bg-hover and border-strong |
| Ghost button | Transparent fill and border; bg-hover on hover |
| Danger button | Error-colored text with the base button treatment |
| Selected button | Primary-soft fill, primary text and border |
| Input / select | `34px` high, `0 10px` padding, 6px radius, elevated fill, 1px border |
| Small input / select | `28px` high, `0 6px` padding, 13px text |
| Textarea | Auto height, `8px 10px` padding, vertical resize |

Disabled buttons use 50% opacity and a not-allowed cursor. Focused inputs use a primary border and the focus-ring shadow. Form fields stack label, control, and hint with a `4px` gap and `12px` separation between fields. Responsive field rows have `10px` gaps and minimum `120px` columns.

**Implementation recommendation:** give each task group one visually dominant action. Use labels with concrete verbs, such as “Run analysis,” “Import model,” or “Save changes.” Define explicit hover styles for accent and danger buttons instead of relying on base button hover behavior.

### Cards, lists, and selection

- Standard card: elevated background, 1px border, 10px radius, 18px padding, smallest shadow.
- Card title row: aligned title and utility action, 8px gap, 12px bottom spacing.
- Linked card hover: primary border and medium shadow. No actual translation or scaling is applied.
- Compact rows: small outline icon, label, optional metadata or trailing action; bg-hover signals interaction.
- Selected rows and options: primary-soft background with a primary outline where appropriate.
- Collection preview cards: `140px` preview region separated by a bottom border, followed by `12px 14px` body padding.

### Tabs, chips, and badges

- Tabs sit above a 1px bottom divider. Each tab has `9px 12px` padding, a `6px` icon gap, and weight 550. Selection uses primary text and a 2px bottom border.
- Tab strips scroll horizontally when needed. Inspector tabs are denser: 13px text and `10px 8px` padding.
- Filter chips use `3px 9px` padding, 12px text, a pill radius, and a 1px border. Selection adds primary-soft fill, primary border, and primary text.
- Status badges are `20px` high with `0 7px` padding, 11px text, weight 650, and a pill radius. Semantic variants use matching foreground/soft pairs and transparent borders.

### Feedback and progress

- Callouts use `10px 12px` padding, a 6px radius, an 18px leading icon, and a `10px` content gap. Semantic borders mix the role color with transparency: 30% for informational callouts and 35% for warning, error, and success.
- Validation rows use a 3px inset severity stripe, a severity icon, a short title, and expandable explanatory content. Explanations connect the problem to its consequence and a possible fix.
- Empty states are centered with `36px 16px` padding, a muted icon, a short heading, and helpful next-step content.
- Progress tracks are `8px` high, pill-shaped, and sunken; fills use primary color.
- Toasts stack at the bottom right, `16px` from the edges, with an `8px` gap. Each has `10px 14px` padding, 6px radius, medium shadow, and a 4px primary or semantic left border. Current widths are `260–420px`.

### Tables and metrics

- Wrap tables in a horizontally scrollable container with a 1px border and 6px radius.
- Body text is 13px; sticky header text is 12px, weight 600, muted, on bg-subtle.
- Cells use `7px 10px` padding and horizontal separators. Hover highlights the entire row.
- Right-align numeric columns and use tabular numerals. Keep units visible and number formatting consistent.
- KPI grids use minimum `170px` columns and `12px` gaps. Tiles use `12px 14px` padding, 10px radius, and a 1px border.
- KPI hierarchy: 12px muted label → 22px bold value → 11px subtle supporting detail. Outcome deltas use semantic colors and weight 650.

### Dialogs and menus

- Dialog backdrop: `rgba(10, 16, 24, 0.5)`, centered layout, `24px` viewport padding.
- Dialog: elevated fill, 1px border, 14px radius, large shadow, width `min(960px, 100%)`, maximum height `calc(100vh - 48px)`.
- Header: `14px 18px` padding and bottom divider. Body: 18px padding and vertical scrolling. Footer: `12px 18px` padding, top divider, actions aligned right with an 8px gap.
- Menus: minimum `230px` width, 6px radius, large shadow, 4px outer padding, 4px below their trigger. Items use `7px 10px` padding.
- Recommended layer order: watermark 10, canvas controls 15, canvas overlay 20, menus 30, dialogs 50, toasts 60, skip link 100.

## 7. Identity, iconography and navigation

### Product mark

The mark is two nested hexagon outlines around a solid hexagon core, pointy side up, drawn in `--brand` on the page background with no tile behind it (geometry in `apps/studio/public/icon.svg`; Studio's `BrandMark` and the viewer's `ProductMark` repeat it). Show it at 30px beside a 15px bold wordmark, “HEXarch”, with “HEX” in `--brand` and “arch” in the text colour, and an 11px subtitle, “Enterprise Architecture Studio”. The favicon is the same mark on a transparent background; the Apple touch icon puts it on white. Slogan: “Model complexity. Design clarity.” Use Lucide outline icons at 18px for navigation, 16px for buttons and 13–14px for compact actions. Draw modelling palette symbols from the reviewed ArchiMate registry.

### Recommended sidebar

Overview and Projects sit above Workspace (Modeler, Views, Analysis, Simulation, Results, Publish) and Learn (Lessons, Examples, Challenges, Reference). Expose the edition in the project header and standalone viewer. Use text labels for critical actions even when navigation is collapsed.

### Product vocabulary

Use Add element, Connect from, Connect to, Explain construct, Remove from view, Delete from model, Arrange view, Run simulation and Publish HTML. Use Domain for 4 and Layer for 3.2. Distinguish Unknown, Unsupported, Ready, Running, Paused, Completed, Cancelled and Failed.

## 8. ArchiMate diagram system

### Design objective and source of truth

Implement the applicable figures and rules from the authorized [C260 specification](https://publications.opengroup.org/c260), including the notation summary and relationship chapter. Use its normative relationships appendix for semantic validation. Use C226 evidence only when rendering or evaluating a 3.2 model. The design system specifies interface dimensions. For notation, record which attributes are required by the source, which reflect a documented notation example, and which are adjustable application choices that preserve conformance.

### Canvas foundation

Use the inherited neutral canvas, optional faint 16px dot grid, snap guides and separate selection state. Brand and status colors may appear on controls, external outlines and annotated overlays. Keep the official primitive visible in every state. Include a clean print/export treatment with clear monochrome legibility and a separate overlay legend when analysis is included.

### SVG primitive and representation registry

Each edition/type/variant record defines the official outer contour, glyph and placement, allowable label zone and representations, text-safe and routing bounds, supported rendering states, source document and exact locator, and independently reviewed fixture IDs. Cover every normative construct and primitive, including applicable composite, group and junction representations. Default and official alternative presentations use stable variant IDs. Maintain stable concept identity across representation changes.

Derive paths and geometry through human review of authorized source figures. Preserve geometric relationships as elements resize. Set measurable implementation tolerances for details the standard leaves unspecified and record the rationale. For unclear or conflicting references, mark the registry entry unresolved and obtain an authoritative interpretation or explicit reviewer decision on discretionary styling. Keep it out of release until resolved. Never set arbitrary corner radii, glyph offsets, arrowhead angles or dash ratios and describe them as official.

### Relationship line, ends and labels

Use an edition-specific mapping from relationship type and qualifiers to path pattern, terminals at each end, open/filled treatment, label and annotation placement. Test optional and directional variants, opposite directions, relationship endpoints where allowed, junction placement, multiplicity where applicable, bidirectional visuals and access variants. Source and target are semantic references whose visual markings are dictated by the relevant variant. Clip routing at the correct silhouette or eligible anchor. Preserve visible terminal shape at bends and near nodes. Use unique marker/definition identifiers across simultaneous views, output files and thumbnails.

Relationship labels follow the route with collision avoidance and readable orientation. Keep event tokens, metrics, errors and selection adornments outside the normative glyph or terminal footprint. Use a distinct overlay layer for analysis and simulation; its labels explain what changed. Reduced motion presents a step state and trace.

### Rendering parity

Editor, palette, inspector, reference, lessons, generated/analytical diagrams, print, SVG export and offline viewer call the same primitive registry. Extend hit areas with transparent geometry. Present accessible names, variant descriptions, direction and relationship properties as text. Use a fit/zoom action where a thumbnail cannot legibly show a primitive. Keep unsupported input visible as a diagnostic record in the repair interface with its original type and source.

## 9. Snap-to-grid, alignment and automatic layout

Use explicit controls for snap, align, distribute, auto-arrange and fit. Retain the 16px optional dot grid and show lightweight guides while dragging. Distinguish temporary guides from persisted view layout. Offer stable domain bands, layered dependency layout and freeform selection, with manual position locks. Use deterministic order and preserve view-local routes and label placements when possible. Preview, detect blocked routes or label collisions and commit through undoable commands.

Support Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z, Cmd/Ctrl+C/V and keyboard selection. Scope G, F and arrange shortcuts to canvas focus and respect text inputs. Provide a keyboard connection flow through source, direction, compatible endpoint and relation. Test zero overlap on the reference small view and readable navigation for dense views. Check paths at 50–150% zoom, narrow panes, resize, both themes and export.

## 10. Data visualization and research chart recipes

### Inherited categorical chart palette

| Token | Light | Dark |
|---|---|---|
| `--chart-1` | `#2a78d6` | `#3987e5` |
| `--chart-2` | `#eb6834` | `#d95926` |
| `--chart-3` | `#1baf7a` | `#199e70` |
| `--chart-grid` | `#e1e0d9` | `#2c2c2a` |
| `--chart-axis` | `#c3c2b7` | `#383835` |
| `--chart-muted` | `#898781` | `#898781` |
| `--chart-surface` | `#ffffff` | `#171e27` |

Use category colors consistently for series. Add labels, shapes or patterns to distinguish categories and keep status colors for outcomes. Keep inherited 2px chart lines, 10% area fills, 4px bar corners and maximum 24px bar thickness. Tooltips use 6px corners, 8px × 10px padding, 12px text and medium shadow. Give axes units, use tabular numbers, preserve scale across comparisons and provide synchronized table equivalents.

| Chart | Treatment |
| --- | --- |
| Impact/dependency | Directional projection plus ordered path evidence |
| Heatmap and coverage | Labeled scale, meaningful thresholds, distinct missing values |
| Simulation timeline | Dedicated scenario lane and time control with units |
| Risk distribution | Show interval/quantiles, sample count and seed |
| Capacity | Label resource, utilization, queue and time unit |
| Migration | Identify plateau/state, prerequisites, milestone and conflicts |

## 11. Architecture Explorer: flagship composition

Use toolbar → wide domain/dimension canvas → docked evidence table or inspector. Keep the full edition framework reference available from the view. Domain View stacks declared groupings and supports isolate/collapse, orientation, dependency expansion and cross-domain edge filters. Dimension View offers Framework, Model, Coverage and Analysis. For 4, title the analytical matrix “Domain × aspect” and present it as a product projection. Use the reviewed C260 framework depiction for its official reference. For 3.2, use the layer/aspect semantics of C226.

Cell labels show classification and number of matching concepts. Selecting a cell reveals a keyboard-accessible list, selects linked model IDs, and leaves room for relationships and explanation. Highlight filters, unclassified records and multiple contextual memberships explicitly. For analysis include metric unit, scale, provenance and missing-data treatment. Figures and tables carry the projection, filter scope and legend.

## 12. Repository, guidance and analysis configuration styling

Stage files with name, identified edition and actionable issue summary. Show affected views and unsupported content before committing. Use the inherited 380px configuration lane and 20px gap, with results below at the responsive breakpoint. Show model revision, scenario, run status, progress and cancel in the run header.

Use a concise context pad with Add, Connect from, Connect to and Explain. The palette type picker shows a verified preview, full name, direction and one-line meaning. With a connection in progress, surface Compatible target, Incompatible target or Active connection through text and icon/outline cues. Announce state changes without repeatedly interrupting screen-reader users. Offer detailed reasons in the Inspector, and give disabled options a readable explanation where useful. Keep guidance preferences per workspace. The same legality and provenance appear in every mode.

Inspector tabs include Properties, Relationships, Validation and Reference. Put type/source/target and editable properties first. Show official source references, usage notes, variant control, incoming/outgoing lists and examples together. The inspector shows local and connected evidence while preserving canvas focus and cross-view selection.

## 13. Results, tables and standalone HTML design

Use the inherited bordered, scrollable table recipe and dense hierarchy from section 6. Put run provenance ahead of summary tiles, compare across compatible units, and allow rows to focus supporting elements. Make path evidence, configuration and trace drill-down available. Figures carry title, units, edition and overlay legend. Keep the report clipboard table editable with a plain-text fallback.

The Publish dialog shows Full model or Selected content, edition, included views/records/assets, documentation and simulation options, saved filename and a clear file-size estimate when available. Put Publish HTML in the primary action position. Provide a compact manifest and successful download state.

The standalone viewer uses the common theme, a 56px header and a compact view/search index. Make search, fit, zoom, filters and theme reachable from the canvas. Provide a readable details panel and keyboard navigation. Display the title, edition and snapshot information. Keep presentation and print export consistent with the shared primitives, inspectable content and the current filter/legend state.

## 14. Learn, challenges and guided examples

Use a sticky 280px index on wider layouts, a readable article column and a shared interactive example canvas. Lessons pair a verified diagram and short explanation with an action and a result. Challenge feedback uses the existing error, warning, recommendation and success treatments with a plain-language repair path. Use the inherited 140px preview cards on the example index. Each of the five sample projects offers Open starter, View completed model, Run scenario and Publish HTML where relevant.

## 15. Dark mode, motion and accessibility

Use local preference, system default and a visible theme switch in the editor and viewer. Avoid inverting finished SVGs. Map reading contrast through reviewed notation-compatible theme roles. Where needed, preserve the official representation on a neutral diagram surface. Keep interaction outlines outside the glyph and confirm legibility at zoom and in print.

Aim for WCAG 2.2 AA in application and publisher. Validate actual foreground/background combinations, including all semantic text states. Preserve inherited palette values as tokens and use contrast-safe role pairings where required. Keep visible focus, logical tab order, keyboard canvas controls, text equivalents for charts and graph relationships, pointer-independent tooltips, and controls usable at browser zoom. Announce validation, publish and run changes. Respect prefers-reduced-motion with instant transitions, static simulation state and manual stepping.

## 16. Implementation CSS tokens

The theme layer carries the inherited UI and chart values. Canvas background, selection, grid and guides retain the SEM Lab values under canvas-specific names. SVG appearance comes from the edition-specific notation registry.

```css
:root,
[data-theme="light"] {
  color-scheme: light;
  --font-sans: 'Inter', 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  --bg: #f4f6f9;
  --bg-elevated: #ffffff;
  --bg-subtle: #eef1f5;
  --bg-sunken: #e6eaf0;
  --bg-hover: #e9eef5;
  --border: #d6dce5;
  --border-strong: #b7c1cf;
  --text: #17202c;
  --text-muted: #4b5867;
  --text-subtle: #6b7787;
  --text-on-primary: #ffffff;
  --primary: #1f5f8b;
  --primary-hover: #184d72;
  --primary-soft: #e3eef7;
  --primary-strong: #123b59;
  --brand: #3e9686;
  --accent: #d9822b;
  --accent-soft: #fbeedd;
  --error: #c0392b;
  --error-soft: #fbe9e7;
  --warning: #b7791f;
  --warning-soft: #fdf3dc;
  --recommendation: #2b6cb0;
  --recommendation-soft: #e6f0fa;
  --info: #5a6779;
  --info-soft: #eef1f5;
  --success: #2f855a;
  --success-soft: #e3f4ea;
  --radius-sm: 6px;
  --radius: 10px;
  --radius-lg: 14px;
  --shadow-sm: 0 1px 2px rgba(16, 24, 40, 0.06);
  --shadow: 0 2px 8px rgba(16, 24, 40, 0.08), 0 1px 2px rgba(16, 24, 40, 0.06);
  --shadow-lg: 0 12px 32px rgba(16, 24, 40, 0.16);
  --focus-ring: 0 0 0 3px rgba(31, 95, 139, 0.35);
  --chart-1: #2a78d6;
  --chart-2: #eb6834;
  --chart-3: #1baf7a;
  --chart-grid: #e1e0d9;
  --chart-axis: #c3c2b7;
  --chart-muted: #898781;
  --chart-surface: #ffffff;
  --canvas-bg: #ffffff;
  --canvas-selection: #1f5f8b;
  --canvas-focus: #d9822b;
  --canvas-grid-dot: #dce4ee;
  --canvas-guide: #2a78d6;
}

[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0f141b;
  --bg-elevated: #171e27;
  --bg-subtle: #1c2430;
  --bg-sunken: #121821;
  --bg-hover: #233042;
  --border: #2b3645;
  --border-strong: #3b4a5e;
  --text: #e6ebf1;
  --text-muted: #b2bdcb;
  --text-subtle: #8a97a8;
  --text-on-primary: #0b1520;
  --primary: #5aa7d8;
  --primary-hover: #7ab9e3;
  --primary-soft: #16314a;
  --primary-strong: #a8d3ef;
  --brand: #5bb5a4;
  --accent: #f0a457;
  --accent-soft: #3a2a17;
  --error: #f2776a;
  --error-soft: #3b1d1a;
  --warning: #e8b45a;
  --warning-soft: #3a2d14;
  --recommendation: #79b2ec;
  --recommendation-soft: #172a40;
  --info: #a3afbf;
  --info-soft: #1f2833;
  --success: #6fcf97;
  --success-soft: #16301f;
  --shadow-sm: 0 1px 2px rgba(16, 24, 40, 0.06);
  --shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
  --shadow-lg: 0 16px 40px rgba(0, 0, 0, 0.6);
  --focus-ring: 0 0 0 3px rgba(90, 167, 216, 0.45);
  --chart-1: #3987e5;
  --chart-2: #d95926;
  --chart-3: #199e70;
  --chart-grid: #2c2c2a;
  --chart-axis: #383835;
  --chart-muted: #898781;
  --chart-surface: #171e27;
  --canvas-bg: #141a22;
  --canvas-selection: #5aa7d8;
  --canvas-focus: #f0a457;
  --canvas-grid-dot: #2b3645;
  --canvas-guide: #79b2ec;
}
```

Add scoped CSS for focus, hit regions, overlays and panel density. Keep notation paths and relationship markers free of broad theme selectors and browser-default marker styles.

## 17. Quality gates and transfer checklist

### Fidelity to SEM Lab

Verify both themes, font stacks, scale, contrast, original 232px/64px sidebar and 56px toolbar, panel widths, card radii, dialog spacing, component density and responsive rearrangement.

### ArchiMate notation quality — P0

- Review every edition-specific symbol and permitted variant against documented figure references. Check silhouettes, inner glyphs, relative placement, typography zones, line pattern, terminal placement, fill and semantic qualifiers.
- Test long labels, diagram scale, rotation of path endings, near-zero segments, nested scenes, parallel routes, overlapping adornments, relationship attachment, both themes, print and multiple mounted SVG instances.
- Require editor/viewer parity and reviewed source-to-fixture traceability. Block release for unresolved visual or semantic discrepancies. See [PLAN.md](PLAN.md#44-definition-of-done--p0-release-gate).

### Analysis and reporting integrity

Use legible legends, distinguish metrics and events from notation, preserve units and missing values, and trace every highlight to an element, rule, run or underlying graph path.

### Accessibility and performance

Exercise essential editor and viewer workflows with keyboard, screen reader and reduced motion. Check narrow split panes, large views, local file viewing and filter/search responsiveness with representative fixtures.

### Suggested project file map

Shared theme and components in packages/ui, reviewed primitives in packages/archimate-notation, SVG adapters in packages/archimate-renderer, authorized source/fixture records in the conformance suite, studio and viewer shells in their own apps.

### One-paragraph visual brief for agents

> Carry forward SEM Lab’s compact cool-gray workspace, blue actions, orange scenario emphasis, quiet borders and dense tools. Use one edition-specific, independently checked SVG notation registry from palette to standalone publisher. Surface guidance and analysis through surrounding controls and overlays while preserving the model’s official visual grammar.
