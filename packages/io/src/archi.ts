import type {
  ExchangeConnection,
  ExchangeElement,
  ExchangeModel,
  ExchangeNode,
  ExchangeOrganizationItem,
  ExchangeProperty,
  ExchangePropertyDefinition,
  ExchangeRelationship,
  ExchangeView,
  ImportIssue,
  LangString,
  ParseResult,
} from './types.ts';
import { DEFAULT_MAX_BYTES } from './exchange.ts';
import { SPECIALIZATION_PROPERTY_ID } from './export3.ts';
import { isExchangeElementType, isExchangeRelationshipType } from './vocabulary.ts';
import { XSI_NS, childElements, parseXmlDocument, sniffRoot, textOf, type DomParserLike } from './xml.ts';
import { ZipError, isZip, listZipEntries, readZipEntry } from './zip.ts';

/**
 * Reader for Archi's own model files (.archimate), the EMF XML of Archi 4 and 5 (model version
 * 4.0.0 and later, ArchiMate 3.x content). It produces the same staging model as the exchange
 * adapter, so the 3.x → 4 migration, its review and its validation apply unchanged.
 *
 * Ground truth (github.com/archimatetool/archi): com.archimatetool.model/model/archimate.ecore
 * for element names, attributes and defaults (EMF omits default values); ModelVersion.java for
 * versions; ArchiveManager.java for archives; and the Open Exchange exporter
 * (XMLModelExporter.java, DiagramModelUtils.java) for how folders, profiles, ids, nested
 * bounds and bendpoints become exchange content. This reader follows that exporter, so a model
 * read here matches the same model exported by Archi and imported as exchange XML.
 */

const ARCHI_NAMESPACE = 'http://www.archimatetool.com/archimate';
/** Namespace of models saved before Archi 2.6; Archi still registers it as an alias. */
const ARCHI_OLD_NAMESPACE = 'http://www.bolton.ac.uk/archimate';
const CANVAS_NAMESPACE = 'http://www.archimatetool.com/archimate/canvas';
export const ARCHI_FORMAT_NAME = 'Archi model file';
/** Format name for a model read from an Archi zip archive (model.xml plus images). */
const ARCHI_ARCHIVE_FORMAT_NAME = 'Archi model archive';
/** Model version 4.0.0 is Archi 4, the first for ArchiMate 3.0; earlier models hold ArchiMate 2 content. */
const MIN_VERSION = '4.0.0';
/** Newest model version this reader was written against (Archi 5, ArchiMate 3.2). */
const KNOWN_VERSION = '5.0.0';

const MAX_DEPTH = 64;
const MAX_ISSUES_PER_CODE = 200;

/** Archi viewpoint ids → exchange viewpoint names (XMLTypeMapper in Archi's exchange plug-in). */
const VIEWPOINTS: Record<string, string> = {
  organization: 'Organization',
  information_structure: 'Information Structure',
  technology: 'Technology',
  layered: 'Layered',
  physical: 'Physical',
  product: 'Product',
  application_structure: 'Application Structure',
  application_usage: 'Application Usage',
  technology_usage: 'Technology Usage',
  business_process_cooperation: 'Business Process Cooperation',
  application_cooperation: 'Application Cooperation',
  service_realization: 'Service Realization',
  implementation_deployment: 'Implementation and Deployment',
  goal_realization: 'Goal Realization',
  requirements_realization: 'Requirements Realization',
  motivation: 'Motivation',
  strategy: 'Strategy',
  capability: 'Capability Map',
  outcome_realization: 'Outcome Realization',
  resource: 'Resource Map',
  project: 'Project',
  migration: 'Migration',
  implementation_migration: 'Implementation and Migration',
  stakeholder: 'Stakeholder',
  value_stream: 'Value Stream',
};

/**
 * Default figure sizes, used where bounds width or height is -1 (the ecore default, so omitted
 * from the file). From Archi's UI providers: 120 × 55 is the default ArchiMate figure size
 * preference; junctions 15 × 15; Grouping and visual groups 400 × 140; notes 185 × 80; the
 * alternate (icon) figure of functions and principles is square.
 */
const SIZE = {
  element: { w: 120, h: 55 },
  square: { w: 55, h: 55 },
  junction: { w: 15, h: 15 },
  group: { w: 400, h: 140 },
  note: { w: 185, h: 80 },
} as const;
const SQUARE_ALTERNATE_FIGURE = new Set(['BusinessFunction', 'ApplicationFunction', 'TechnologyFunction', 'Principle']);

/** IAccessRelationship: WRITE_ACCESS = 0 (the default), READ_ACCESS = 1, UNSPECIFIED_ACCESS = 2, READ_WRITE_ACCESS = 3. */
const ACCESS_TYPES: Record<string, ExchangeRelationship['accessType']> = { '0': 'Write', '1': 'Read', '2': 'Access', '3': 'ReadWrite' };

/** Attributes of diagram objects and connections that are structure, not appearance. */
const STRUCTURAL_ATTRIBUTES = new Set(['id', 'name', 'archimateElement', 'archimateRelationship', 'model', 'source', 'target', 'targetConnections', 'locked', 'imagePath']);

/* ── Detection ─────────────────────────────────────────────────────────── */

/** True when the text looks like an Archi model file (root <archimate:model> in Archi's namespace). */
export function isArchiModel(text: string): boolean {
  if (typeof text !== 'string') return false;
  const root = sniffRoot(text);
  return Boolean(root && root.localName === 'model' && (root.namespace === ARCHI_NAMESPACE || root.namespace === ARCHI_OLD_NAMESPACE));
}

/** True when the bytes are a zip archive, the form Archi saves a model with images in. */
export function isZipArchive(bytes: Uint8Array): boolean {
  return isZip(bytes);
}

/** -1, 0 or 1; missing parts count as 0 ("5" equals "5.0.0"). */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/* ── Parse context ─────────────────────────────────────────────────────── */

type Tally =
  | 'prefixed'
  | 'appearance'
  | 'features'
  | 'imageRefs'
  | 'imageShapes'
  | 'viewDetails'
  | 'folderProperties'
  | 'nestedConnections'
  | 'detachedConnections'
  | 'propertyWithoutKey'
  | 'viewReferences'
  | 'extraProfiles'
  | 'routing';

interface Profile {
  name: string;
  conceptType: string;
}

interface Ctx {
  issues: ImportIssue[];
  perCode: Map<string, number>;
  ids: Map<string, string>;
  tally: Record<Tally, number>;
  propertyKeys: Map<string, string>;
  propertyDefinitions: ExchangePropertyDefinition[];
  profiles: Map<string, Profile>;
  /** Exchange id → exchange element type. */
  elementTypes: Map<string, string>;
  relationshipIds: Set<string>;
  /** Name of every diagram model in the file (also sketch and canvas), for view references. */
  diagrams: Map<string, string>;
  pendingViews: Element[];
}

function issue(ctx: Ctx, severity: ImportIssue['severity'], code: string, message: string, ids: string[] = []): void {
  const n = (ctx.perCode.get(code) ?? 0) + 1;
  ctx.perCode.set(code, n);
  if (n <= MAX_ISSUES_PER_CODE) ctx.issues.push({ severity, code, message, ids });
}

/** Archi's exchange exporter puts "id-" in front of identifiers that start with a digit (checkID). */
function exId(raw: string): string {
  return /^\d/.test(raw) ? `id-${raw}` : raw;
}

function register(ctx: Ctx, raw: string, kind: string): string {
  const id = exId(raw);
  if (id !== raw) ctx.tally.prefixed += 1;
  if (!/^[A-Za-z_À-￿][\w.\-·À-￿]*$/.test(id)) {
    issue(ctx, 'warning', 'invalid-identifier', `Identifier “${id.slice(0, 80)}” (${kind}) is not a valid XML ID; exports may not validate.`, [id]);
  }
  const prior = ctx.ids.get(id);
  if (prior) issue(ctx, 'error', 'duplicate-identifier', `Identifier ${id} is used more than once (${prior} and ${kind}). Identifiers must be unique in the file.`, [id]);
  else ctx.ids.set(id, kind);
  return id;
}

/** xsi:type split into namespace and local name ("archimate:BusinessActor"). */
function xsiType(el: Element): { ns: string | null; local: string; raw: string } {
  const raw = (el.getAttributeNS(XSI_NS, 'type') ?? '').trim();
  const colon = raw.indexOf(':');
  if (colon < 0) return { ns: null, local: raw, raw };
  return { ns: el.lookupNamespaceURI(raw.slice(0, colon)), local: raw.slice(colon + 1), raw };
}

const isArchiNs = (ns: string | null) => ns === ARCHI_NAMESPACE || ns === ARCHI_OLD_NAMESPACE;
const lang = (value: string | null | undefined): LangString[] => (value ? [{ value }] : []);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function unsupported(ctx: Ctx, parent: Element, child: Element, owner: string): void {
  issue(ctx, 'warning', 'unsupported-content', `<${child.localName}> inside <${parent.localName}>${owner ? ` ${owner}` : ''} is not part of the Archi model format this importer knows and was left out.`, owner ? [owner] : []);
}

function readProperty(ctx: Ctx, el: Element): ExchangeProperty | null {
  const key = el.getAttribute('key') ?? '';
  if (!key.trim()) {
    ctx.tally.propertyWithoutKey += 1;
    return null;
  }
  let ref = ctx.propertyKeys.get(key);
  if (!ref) {
    ref = `propid-${ctx.propertyKeys.size + 1}`;
    ctx.propertyKeys.set(key, ref);
    ctx.propertyDefinitions.push({ identifier: ref, names: [{ value: key }], type: 'string' });
  }
  return { definitionRef: ref, values: [{ value: el.getAttribute('value') ?? '' }] };
}

/** The first profile becomes the "specialization" property, as Archi's exchange exporter writes it. */
function specialization(ctx: Ctx, el: Element, id: string, type: string): ExchangeProperty | null {
  const refs = (el.getAttribute('profiles') ?? '').trim().split(/\s+/).filter(Boolean);
  if (!refs.length) return null;
  if (refs.length > 1) ctx.tally.extraProfiles += 1;
  const profile = ctx.profiles.get(refs[0]);
  if (!profile) {
    issue(ctx, 'warning', 'dangling-reference', `${id} refers to specialization ${refs[0]}, which is not defined in the file; the specialization was left out.`, [id]);
    return null;
  }
  if (profile.conceptType && profile.conceptType !== type) {
    issue(ctx, 'warning', 'profile-type-mismatch', `Specialization “${profile.name}” is defined for ${profile.conceptType} but used on ${id} (${type}); it is kept.`, [id]);
  }
  if (!ctx.propertyDefinitions.some((d) => d.identifier === SPECIALIZATION_PROPERTY_ID)) {
    ctx.propertyDefinitions.push({ identifier: SPECIALIZATION_PROPERTY_ID, names: [{ value: 'Specialization' }], type: 'string' });
  }
  return { definitionRef: SPECIALIZATION_PROPERTY_ID, values: [{ value: profile.name }] };
}

/** Documentation, properties and features of a concept; anything else is reported. */
function readConceptChildren(ctx: Ctx, el: Element, id: string, target: { documentation: LangString[]; properties: ExchangeProperty[] }): void {
  for (const c of childElements(el)) {
    if (c.namespaceURI) unsupported(ctx, el, c, id);
    else if (c.localName === 'documentation') target.documentation.push(...lang(textOf(c)));
    else if (c.localName === 'property') {
      const p = readProperty(ctx, c);
      if (p) target.properties.push(p);
    } else if (c.localName === 'feature') ctx.tally.features += 1;
    else unsupported(ctx, el, c, id);
  }
}

function readElement(ctx: Ctx, el: Element, raw: string, type: string): ExchangeElement {
  const identifier = register(ctx, raw, 'element');
  const element: ExchangeElement = { identifier, type, names: lang(el.getAttribute('name')), documentation: [], properties: [] };
  readConceptChildren(ctx, el, identifier, element);
  const spec = specialization(ctx, el, identifier, type === 'AndJunction' || type === 'OrJunction' ? 'Junction' : type);
  if (spec) element.properties.push(spec);
  ctx.elementTypes.set(identifier, type);
  return element;
}

function readRelationship(ctx: Ctx, el: Element, raw: string, archiType: string): ExchangeRelationship {
  const identifier = register(ctx, raw, 'relationship');
  const type = archiType.endsWith('Relationship') ? archiType.slice(0, -'Relationship'.length) : archiType;
  const source = el.getAttribute('source');
  const target = el.getAttribute('target');
  const rel: ExchangeRelationship = {
    identifier,
    type,
    source: source ? exId(source) : '',
    target: target ? exId(target) : '',
    names: lang(el.getAttribute('name')),
    documentation: [],
    properties: [],
  };
  if (!source || !target) issue(ctx, 'error', 'missing-reference', `Relationship ${identifier} lacks a ${!source ? 'source' : 'target'}.`, [identifier]);
  if (type === 'Access') {
    // EMF omits the default, so a missing accessType is write access.
    const value = (el.getAttribute('accessType') ?? '0').trim();
    rel.accessType = ACCESS_TYPES[value] ?? 'Write';
    if (!ACCESS_TYPES[value]) issue(ctx, 'warning', 'invalid-attribute', `accessType="${value.slice(0, 20)}" on relationship ${identifier} is not an Archi access type; it is read as write, Archi's default.`, [identifier]);
  } else if (type === 'Influence') {
    const strength = el.getAttribute('strength');
    if (strength) rel.modifier = strength;
  } else if (type === 'Association') {
    if ((el.getAttribute('directed') ?? '').trim() === 'true') rel.isDirected = true;
  }
  if (!isExchangeRelationshipType(type)) {
    issue(ctx, 'warning', 'unknown-type', `Relationship ${identifier} has type “${archiType}”, which is not an ArchiMate 3.x relationship type. It is kept for review.`, [identifier]);
  }
  readConceptChildren(ctx, el, identifier, rel);
  const spec = specialization(ctx, el, identifier, archiType);
  if (spec) rel.properties.push(spec);
  ctx.relationshipIds.add(identifier);
  return rel;
}

/* ── Folders ───────────────────────────────────────────────────────────── */

/** Reads a folder's contents into the model; returns its organization item. */
function readFolder(ctx: Ctx, model: ExchangeModel, el: Element, depth: number): ExchangeOrganizationItem {
  const item: ExchangeOrganizationItem = { labels: lang(el.getAttribute('name')), documentation: [], items: [] };
  const id = el.getAttribute('id') ?? '';
  if (id) register(ctx, id, 'folder');
  const refs: ExchangeOrganizationItem[] = [];
  for (const c of childElements(el)) {
    if (c.namespaceURI) {
      unsupported(ctx, el, c, exId(id));
      continue;
    }
    switch (c.localName) {
      case 'folder':
        if (depth >= MAX_DEPTH) issue(ctx, 'warning', 'too-deep', `Folders are nested more than ${MAX_DEPTH} levels deep; deeper folders were left out.`);
        else item.items.push(readFolder(ctx, model, c, depth + 1));
        break;
      case 'element': {
        const ref = readFolderEntry(ctx, model, c);
        if (ref) refs.push({ identifierRef: ref, labels: [], documentation: [], items: [] });
        break;
      }
      case 'documentation':
        item.documentation.push(...lang(textOf(c)));
        break;
      case 'property':
        ctx.tally.folderProperties += 1;
        break;
      case 'feature':
        ctx.tally.features += 1;
        break;
      default:
        unsupported(ctx, el, c, exId(id));
    }
  }
  // Sub-folders first, then the folder's own entries, as Archi's exporter writes them.
  item.items.push(...refs);
  return item;
}

/** One <element> of a folder: an element, a relationship or a diagram. Returns the id it is filed under, if carried. */
function readFolderEntry(ctx: Ctx, model: ExchangeModel, el: Element): string | null {
  const t = xsiType(el);
  const raw = el.getAttribute('id') ?? '';
  const name = el.getAttribute('name') ?? '';
  if (!raw) {
    issue(ctx, 'error', 'missing-identifier', `A folder entry${t.local ? ` of type ${t.local}` : ''}${name ? ` named “${name.slice(0, 80)}”` : ''} has no id and was skipped.`);
    return null;
  }
  if (isArchiNs(t.ns)) {
    if (t.local === 'ArchimateDiagramModel') {
      ctx.diagrams.set(exId(raw), name);
      ctx.pendingViews.push(el);
      return exId(raw);
    }
    if (t.local === 'SketchModel') {
      register(ctx, raw, 'sketch view');
      ctx.diagrams.set(exId(raw), name);
      issue(ctx, 'warning', 'sketch-not-imported', `Sketch view “${name || exId(raw)}” was left out: EnterArch has no sketch views.`, [exId(raw)]);
      return null;
    }
    if (t.local === 'Junction') {
      const type = (el.getAttribute('type') ?? '').trim();
      if (type !== '' && type !== 'and' && type !== 'or') {
        issue(ctx, 'warning', 'invalid-attribute', `Junction ${exId(raw)} has type “${type.slice(0, 20)}”; it is read as an And junction.`, [exId(raw)]);
      }
      model.elements.push(readElement(ctx, el, raw, type === 'or' ? 'OrJunction' : 'AndJunction'));
      return exId(raw);
    }
    if (t.local.endsWith('Relationship') || (el.hasAttribute('source') && el.hasAttribute('target'))) {
      model.relationships.push(readRelationship(ctx, el, raw, t.local));
      return exId(raw);
    }
    const element = readElement(ctx, el, raw, t.local);
    if (!isExchangeElementType(t.local)) {
      issue(ctx, 'warning', 'unknown-type', `Element ${element.identifier} has type “${t.local}”, which is not an ArchiMate 3.x element type. It is kept for review; migration will ask what to do with it.`, [element.identifier]);
    }
    model.elements.push(element);
    return element.identifier;
  }
  if (t.ns === CANVAS_NAMESPACE && t.local === 'CanvasModel') {
    register(ctx, raw, 'canvas view');
    ctx.diagrams.set(exId(raw), name);
    issue(ctx, 'warning', 'canvas-not-imported', `Canvas view “${name || exId(raw)}” was left out: EnterArch has no canvas views.`, [exId(raw)]);
    return null;
  }
  issue(ctx, 'warning', 'unsupported-content', `${exId(raw)}${name ? ` “${name.slice(0, 80)}”` : ''} has type “${t.raw.slice(0, 80) || 'none'}”, which this importer does not know; it was left out.`, [exId(raw)]);
  return null;
}

/* ── Views ─────────────────────────────────────────────────────────────── */

interface RawNode {
  id: string;
  type: 'Element' | 'Container' | 'Label';
  elementRef?: string;
  label?: string;
  refModel?: string;
  /** Absolute position, before the negative-space offset. */
  x: number;
  y: number;
  w: number;
  h: number;
  children: RawNode[];
}

interface RawBendpoint {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface RawConnection {
  id: string;
  type: 'Relationship' | 'Line';
  relationshipRef?: string;
  source: string;
  target: string;
  bendpoints: RawBendpoint[];
}

interface ViewBuild {
  viewId: string;
  nodes: Map<string, RawNode>;
  roots: RawNode[];
  connections: RawConnection[];
  /** Ids of shapes and connections left out (images, unknown types), so their connections go too. */
  dropped: Set<string>;
}

function intAttr(ctx: Ctx, el: Element, name: string, fallback: number, owner: string): number {
  const raw = el.getAttribute(name);
  if (raw === null) return fallback;
  const n = Number(raw.trim());
  if (raw.trim() === '' || !Number.isInteger(n)) {
    issue(ctx, 'warning', 'invalid-geometry', `${owner} has ${name}="${raw.slice(0, 20)}", which is not a whole number; ${fallback} is used.`, [owner]);
    return fallback;
  }
  return n;
}

function defaultSize(ctx: Ctx, kind: string, el: Element, elementRef?: string): { w: number; h: number } {
  if (kind === 'Group') return SIZE.group;
  if (kind === 'Note') return SIZE.note;
  if (kind === 'DiagramObject' && elementRef) {
    const type = ctx.elementTypes.get(elementRef) ?? '';
    if (type === 'AndJunction' || type === 'OrJunction') return SIZE.junction;
    if (type === 'Grouping') return SIZE.group;
    if (SQUARE_ALTERNATE_FIGURE.has(type) && el.getAttribute('type') === '1') return SIZE.square;
  }
  return SIZE.element;
}

/**
 * Marks a left-out shape or connection and everything inside or attached to it, so that
 * connections to them are left out too. Returns how many shapes were inside; the connections
 * among them are counted as dropped.
 */
function dropSubtree(ctx: Ctx, vb: ViewBuild, el: Element): number {
  let shapes = 0;
  const visit = (e: Element, root: boolean) => {
    const id = e.getAttribute('id');
    if (id) vb.dropped.add(exId(id));
    if (!root) {
      if (e.localName === 'child') shapes += 1;
      else ctx.tally.detachedConnections += 1;
    }
    for (const c of childElements(e)) if (c.localName === 'child' || c.localName === 'sourceConnection') visit(c, false);
  };
  visit(el, true);
  return shapes;
}

function countAppearance(ctx: Ctx, el: Element): void {
  let styled = false;
  for (let i = 0; i < el.attributes.length; i += 1) {
    const a = el.attributes[i];
    if (a.namespaceURI || a.name.startsWith('xmlns')) continue;
    if (a.localName === 'imagePath') ctx.tally.imageRefs += 1;
    else if (!STRUCTURAL_ATTRIBUTES.has(a.localName)) styled = true;
  }
  if (styled) ctx.tally.appearance += 1;
}

function readNode(ctx: Ctx, vb: ViewBuild, el: Element, parent: RawNode | null, depth: number): void {
  const t = xsiType(el);
  const raw = el.getAttribute('id') ?? '';
  const kind = isArchiNs(t.ns) ? t.local : '';
  if (kind === 'DiagramModelImage') {
    ctx.tally.imageShapes += 1;
    dropSubtree(ctx, vb, el);
    return;
  }
  if (!['DiagramObject', 'Group', 'Note', 'DiagramModelReference'].includes(kind)) {
    const n = dropSubtree(ctx, vb, el);
    issue(ctx, 'warning', 'unsupported-content', `A shape of type “${t.raw.slice(0, 80) || 'none'}” in view ${vb.viewId} is not something this importer knows; it was left out${n ? ` with ${plural(n, 'shape', 'shapes')} inside it` : ''}.`, [vb.viewId]);
    return;
  }
  if (!raw) {
    const n = dropSubtree(ctx, vb, el);
    issue(ctx, 'warning', 'missing-identifier', `A shape in view ${vb.viewId} has no id and was left out${n ? ` with ${plural(n, 'shape', 'shapes')} inside it` : ''}.`, [vb.viewId]);
    return;
  }
  const id = register(ctx, raw, 'node');
  countAppearance(ctx, el);
  const node: RawNode = { id, type: kind === 'DiagramObject' ? 'Element' : kind === 'Group' ? 'Container' : 'Label', x: 0, y: 0, w: 0, h: 0, children: [] };
  if (kind === 'DiagramObject') {
    const ref = el.getAttribute('archimateElement');
    if (ref) node.elementRef = exId(ref);
    else issue(ctx, 'warning', 'missing-reference', `Shape ${id} in view ${vb.viewId} does not say which element it shows.`, [id]);
  } else if (kind === 'Group') {
    node.label = el.getAttribute('name') ?? '';
  } else if (kind === 'DiagramModelReference') {
    const ref = el.getAttribute('model');
    if (ref) node.refModel = exId(ref);
    ctx.tally.viewReferences += 1;
  }
  let bounds: Element | null = null;
  const later: Element[] = [];
  for (const c of childElements(el)) {
    if (c.namespaceURI) {
      unsupported(ctx, el, c, id);
      continue;
    }
    switch (c.localName) {
      case 'bounds':
        bounds = c;
        break;
      case 'child':
        if (kind === 'DiagramObject' || kind === 'Group') later.push(c);
        else unsupported(ctx, el, c, id);
        break;
      case 'sourceConnection':
        later.push(c);
        break;
      case 'content':
        if (kind === 'Note') node.label = textOf(c);
        else unsupported(ctx, el, c, id);
        break;
      case 'documentation':
      case 'property':
        ctx.tally.viewDetails += 1;
        break;
      case 'feature':
        ctx.tally.features += 1;
        break;
      default:
        unsupported(ctx, el, c, id);
    }
  }
  // Bounds are relative to the parent shape (Archi's DiagramModelUtils.getAbsoluteBounds adds the parents' x and y).
  const size = defaultSize(ctx, kind, el, node.elementRef);
  const x = bounds ? intAttr(ctx, bounds, 'x', 0, id) : 0;
  const y = bounds ? intAttr(ctx, bounds, 'y', 0, id) : 0;
  const w = bounds ? intAttr(ctx, bounds, 'width', -1, id) : -1;
  const h = bounds ? intAttr(ctx, bounds, 'height', -1, id) : -1;
  node.x = (parent?.x ?? 0) + x;
  node.y = (parent?.y ?? 0) + y;
  // -1 is Archi's "default size"; each dimension is resolved on its own (GEF XYLayout).
  node.w = w === -1 ? size.w : w;
  node.h = h === -1 ? size.h : h;
  if (node.w <= 0 || node.h <= 0) {
    issue(ctx, 'warning', 'invalid-geometry', `Shape ${id} in view ${vb.viewId} has size ${node.w} × ${node.h}; the default size is used.`, [id]);
    if (node.w <= 0) node.w = size.w;
    if (node.h <= 0) node.h = size.h;
  }
  vb.nodes.set(id, node);
  if (parent) parent.children.push(node);
  else vb.roots.push(node);
  for (const c of later) {
    if (c.localName === 'sourceConnection') readConnection(ctx, vb, c, id, depth);
    else if (depth >= MAX_DEPTH) issue(ctx, 'warning', 'too-deep', `Shapes in view ${vb.viewId} are nested more than ${MAX_DEPTH} levels deep; deeper shapes were left out.`, [vb.viewId]);
    else readNode(ctx, vb, c, node, depth + 1);
  }
}

function readConnection(ctx: Ctx, vb: ViewBuild, el: Element, containerId: string, depth: number): void {
  const t = xsiType(el);
  const raw = el.getAttribute('id') ?? '';
  // EMF leaves out xsi:type when the class is the reference's own type: a plain connection has none.
  const kind = !t.raw ? 'DiagramModelConnection' : isArchiNs(t.ns) ? t.local : '';
  if (kind !== 'Connection' && kind !== 'DiagramModelConnection') {
    dropSubtree(ctx, vb, el);
    issue(ctx, 'warning', 'unsupported-content', `A connection of type “${t.raw.slice(0, 80) || 'none'}” in view ${vb.viewId} is not something this importer knows; it was left out.`, [vb.viewId]);
    return;
  }
  if (!raw) {
    dropSubtree(ctx, vb, el);
    issue(ctx, 'warning', 'missing-identifier', `A connection in view ${vb.viewId} has no id and was left out.`, [vb.viewId]);
    return;
  }
  const id = register(ctx, raw, 'connection');
  countAppearance(ctx, el);
  const source = el.getAttribute('source');
  const target = el.getAttribute('target');
  const conn: RawConnection = { id, type: kind === 'Connection' ? 'Relationship' : 'Line', source: source ? exId(source) : containerId, target: target ? exId(target) : '', bendpoints: [] };
  if (kind === 'Connection') {
    const ref = el.getAttribute('archimateRelationship');
    if (ref) conn.relationshipRef = exId(ref);
    else issue(ctx, 'warning', 'missing-reference', `Connection ${id} in view ${vb.viewId} does not say which relationship it shows.`, [id]);
  }
  if (!target) issue(ctx, 'warning', 'missing-reference', `Connection ${id} in view ${vb.viewId} has no target.`, [id]);
  const nested: Element[] = [];
  for (const c of childElements(el)) {
    if (c.namespaceURI) {
      unsupported(ctx, el, c, id);
      continue;
    }
    switch (c.localName) {
      case 'bendpoint':
        conn.bendpoints.push({ startX: intAttr(ctx, c, 'startX', 0, id), startY: intAttr(ctx, c, 'startY', 0, id), endX: intAttr(ctx, c, 'endX', 0, id), endY: intAttr(ctx, c, 'endY', 0, id) });
        break;
      case 'sourceConnection':
        nested.push(c);
        break;
      case 'documentation':
      case 'property':
        ctx.tally.viewDetails += 1;
        break;
      case 'feature':
        ctx.tally.features += 1;
        break;
      default:
        unsupported(ctx, el, c, id);
    }
  }
  vb.connections.push(conn);
  for (const c of nested) {
    if (depth >= MAX_DEPTH) issue(ctx, 'warning', 'too-deep', `Connections in view ${vb.viewId} are attached to each other more than ${MAX_DEPTH} levels deep; deeper ones were left out.`, [vb.viewId]);
    else readConnection(ctx, vb, c, id, depth + 1);
  }
}

/**
 * Absolute bendpoints, as Archi's DiagramModelUtils.getAbsoluteBendpointPositions computes them:
 * each bendpoint is stored as offsets from the source and target centres, and is placed at the
 * weighted mix of the two, with weight (index + 1) / (count + 1).
 */
function absoluteBendpoints(conn: RawConnection, src: RawNode, tgt: RawNode): { x: number; y: number }[] {
  const count = conn.bendpoints.length + 1;
  return conn.bendpoints.map((bp, i) => {
    const weight = (i + 1) / count;
    const startX = (src.x + Math.trunc(src.w / 2) + bp.startX) * (1 - weight);
    const startY = (src.y + Math.trunc(src.h / 2) + bp.startY) * (1 - weight);
    const endX = (tgt.x + Math.trunc(tgt.w / 2) + bp.endX) * weight;
    const endY = (tgt.y + Math.trunc(tgt.h / 2) + bp.endY) * weight;
    return { x: Math.trunc(startX + endX), y: Math.trunc(startY + endY) };
  });
}

function readView(ctx: Ctx, el: Element): ExchangeView {
  const identifier = register(ctx, el.getAttribute('id') ?? '', 'view');
  const view: ExchangeView = { identifier, type: 'Diagram', names: lang(el.getAttribute('name')), documentation: [], properties: [], nodes: [], connections: [] };
  const viewpoint = (el.getAttribute('viewpoint') ?? '').trim();
  if (viewpoint) view.viewpoint = VIEWPOINTS[viewpoint] ?? viewpoint;
  if ((el.getAttribute('connectionRouterType') ?? '0').trim() !== '0') ctx.tally.routing += 1;
  const vb: ViewBuild = { viewId: identifier, nodes: new Map(), roots: [], connections: [], dropped: new Set() };
  for (const c of childElements(el)) {
    if (c.namespaceURI) {
      unsupported(ctx, el, c, identifier);
      continue;
    }
    switch (c.localName) {
      case 'child':
        readNode(ctx, vb, c, null, 0);
        break;
      case 'documentation':
        view.documentation.push(...lang(textOf(c)));
        break;
      case 'property': {
        const p = readProperty(ctx, c);
        if (p) view.properties.push(p);
        break;
      }
      case 'feature':
        ctx.tally.features += 1;
        break;
      default:
        unsupported(ctx, el, c, identifier);
    }
  }

  // Connections: drop those attached to left-out shapes and, as Archi's exporter does, those
  // between a shape and a shape nested directly inside it; then place bendpoints.
  const kept: { conn: RawConnection; points: { x: number; y: number }[] }[] = [];
  const connectionIds = new Set<string>();
  for (const conn of vb.connections) {
    if (vb.dropped.has(conn.source) || vb.dropped.has(conn.target)) {
      ctx.tally.detachedConnections += 1;
      vb.dropped.add(conn.id);
      continue;
    }
    const src = vb.nodes.get(conn.source);
    const tgt = vb.nodes.get(conn.target);
    if (conn.type === 'Relationship' && src?.type === 'Element' && tgt?.type === 'Element' && (src.children.includes(tgt) || tgt.children.includes(src))) {
      ctx.tally.nestedConnections += 1;
      vb.dropped.add(conn.id);
      continue;
    }
    connectionIds.add(conn.id);
    // Bendpoints of connections attached to connections are not placed (Archi's exporter skips them too).
    kept.push({ conn, points: src && tgt ? absoluteBendpoints(conn, src, tgt) : [] });
  }
  // A connection attached to a connection that was dropped later in the list.
  const live = kept.filter(({ conn }) => {
    if (vb.dropped.has(conn.source) || vb.dropped.has(conn.target)) {
      ctx.tally.detachedConnections += 1;
      return false;
    }
    return true;
  });

  // Negative space: Archi allows negative coordinates; its exporter shifts the view so that
  // nothing is left of or above the origin. Nested shapes and bendpoints count too.
  let minX = 0;
  let minY = 0;
  for (const n of vb.nodes.values()) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
  }
  for (const { points } of live) {
    for (const p of points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
    }
  }

  const toNode = (n: RawNode): ExchangeNode => {
    const out: ExchangeNode = { identifier: n.id, type: n.type, x: n.x - minX, y: n.y - minY, w: n.w, h: n.h, labels: [], nodes: n.children.map(toNode) };
    if (n.elementRef !== undefined) out.elementRef = n.elementRef;
    if (n.refModel !== undefined) {
      const target = ctx.diagrams.get(n.refModel);
      if (target === undefined) issue(ctx, 'warning', 'dangling-view-reference', `View reference ${n.id} in view ${identifier} opens ${n.refModel}, which is not a view in the file.`, [n.id]);
      out.labels = lang(target);
    } else out.labels = lang(n.label);
    return out;
  };
  view.nodes = vb.roots.map(toNode);
  for (const { conn, points } of live) {
    const out: ExchangeConnection = { identifier: conn.id, type: conn.type, source: conn.source, target: conn.target, bendpoints: points.map((p) => ({ x: p.x - minX, y: p.y - minY })) };
    if (conn.relationshipRef !== undefined) out.relationshipRef = conn.relationshipRef;
    view.connections.push(out);
    for (const [label, ref] of [['source', conn.source], ['target', conn.target]] as const) {
      if (ref && !vb.nodes.has(ref) && !connectionIds.has(ref)) {
        issue(ctx, 'warning', 'dangling-view-reference', `Connection ${conn.id} in view ${identifier} has ${label} ${ref}, which is not a shape or connection of that view.`, [conn.id]);
      }
    }
  }
  return view;
}

/* ── Model ─────────────────────────────────────────────────────────────── */

function readModel(ctx: Ctx, root: Element, version: string): ExchangeModel {
  const raw = root.getAttribute('id') ?? '';
  const model: ExchangeModel = {
    identifier: raw ? register(ctx, raw, 'model') : 'archi-model',
    version,
    names: lang(root.getAttribute('name')),
    documentation: [],
    properties: [],
    propertyDefinitions: ctx.propertyDefinitions,
    elements: [],
    relationships: [],
    organizations: [],
    views: [],
    preserved: [],
  };
  if (!raw) issue(ctx, 'warning', 'missing-identifier', 'The model has no id; “archi-model” is used.');
  // Profiles are written after the folders, but elements refer to them: read them first.
  for (const c of childElements(root)) {
    if (c.namespaceURI || c.localName !== 'profile') continue;
    const id = c.getAttribute('id') ?? '';
    if (!id) {
      issue(ctx, 'warning', 'missing-identifier', `Specialization “${(c.getAttribute('name') ?? '').slice(0, 80)}” has no id and was left out.`);
      continue;
    }
    register(ctx, id, 'specialization');
    ctx.profiles.set(id, { name: c.getAttribute('name') ?? '', conceptType: c.getAttribute('conceptType') ?? '' });
    if (c.getAttribute('imagePath')) ctx.tally.imageRefs += 1;
  }
  let metadata = false;
  for (const c of childElements(root)) {
    if (c.namespaceURI) {
      unsupported(ctx, root, c, '');
      continue;
    }
    switch (c.localName) {
      case 'folder': {
        const item = readFolder(ctx, model, c, 1);
        // Archi's exporter leaves out top-level folders with nothing in them.
        if (childElements(c).some((x) => x.localName === 'folder' || x.localName === 'element')) model.organizations.push(item);
        break;
      }
      case 'purpose':
        model.documentation.push(...lang(textOf(c)));
        break;
      case 'property': {
        const p = readProperty(ctx, c);
        if (p) model.properties.push(p);
        break;
      }
      case 'profile':
        break;
      case 'metadata':
        metadata = true;
        break;
      case 'feature':
        ctx.tally.features += 1;
        break;
      default:
        unsupported(ctx, root, c, '');
    }
  }
  for (const v of ctx.pendingViews) model.views.push(readView(ctx, v));
  if (metadata) issue(ctx, 'info', 'metadata-not-carried', 'The model metadata (Archi’s Dublin Core entries) was not imported.');
  return model;
}

function checkReferences(ctx: Ctx, model: ExchangeModel): void {
  for (const r of model.relationships) {
    for (const [label, ref] of [['source', r.source], ['target', r.target]] as const) {
      if (ref && !ctx.elementTypes.has(ref) && !ctx.relationshipIds.has(ref)) {
        issue(ctx, 'error', 'dangling-reference', `Relationship ${r.identifier} has ${label} ${ref}, which is not an element or relationship in the file.`, [r.identifier]);
      }
    }
  }
  const visit = (nodes: ExchangeNode[]) => {
    for (const n of nodes) {
      if (n.elementRef !== undefined && !ctx.elementTypes.has(n.elementRef)) {
        issue(ctx, 'warning', 'dangling-view-reference', `Shape ${n.identifier} shows ${n.elementRef}, which is not an element in the file.`, [n.identifier]);
      }
      visit(n.nodes);
    }
  };
  for (const v of model.views) {
    visit(v.nodes);
    for (const c of v.connections) {
      if (c.relationshipRef !== undefined && !ctx.relationshipIds.has(c.relationshipRef)) {
        issue(ctx, 'warning', 'dangling-view-reference', `Connection ${c.identifier} shows ${c.relationshipRef}, which is not a relationship in the file.`, [c.identifier]);
      }
    }
  }
}

function summarize(ctx: Ctx, archive: ArchiArchiveInfo | undefined): void {
  const t = ctx.tally;
  if (t.prefixed) issue(ctx, 'info', 'identifier-prefixed', `${plural(t.prefixed, 'identifier starts', 'identifiers start')} with a digit, which XML does not allow; “id-” was put in front, as Archi does when it exports an exchange file.`);
  if (t.propertyWithoutKey) issue(ctx, 'warning', 'property-without-key', `${plural(t.propertyWithoutKey, 'property has', 'properties have')} no key and ${t.propertyWithoutKey === 1 ? 'was' : 'were'} left out.`);
  if (t.extraProfiles) issue(ctx, 'warning', 'extra-specializations', `${plural(t.extraProfiles, 'concept has', 'concepts have')} more than one specialization; only the first is kept.`);
  if (t.folderProperties) issue(ctx, 'info', 'folder-properties-not-carried', `Properties on ${plural(t.folderProperties, 'folder', 'folders')} were not imported.`);
  if (t.imageShapes) issue(ctx, 'warning', 'image-shapes-dropped', `${plural(t.imageShapes, 'image shape was', 'image shapes were')} left out of views: EnterArch views do not show pictures.`);
  if (archive) {
    const others = archive.otherEntries ? ` It also holds ${plural(archive.otherEntries, 'other file', 'other files')}, which ${archive.otherEntries === 1 ? 'was' : 'were'} ignored.` : '';
    issue(ctx, 'info', 'images-not-imported', `The file is an Archi archive with ${plural(archive.images, 'image', 'images')}. Images are not imported.${others}`);
  }
  if (t.imageRefs) issue(ctx, 'info', 'images-not-imported', `${plural(t.imageRefs, 'shape or specialization uses', 'shapes or specializations use')} a custom image. Images are not imported.`);
  if (t.detachedConnections) issue(ctx, 'warning', 'connections-dropped', `${plural(t.detachedConnections, 'connection was', 'connections were')} left out because ${t.detachedConnections === 1 ? 'it was' : 'they were'} attached to a shape that was left out.`);
  if (t.nestedConnections) issue(ctx, 'info', 'nested-connections-hidden', `${plural(t.nestedConnections, 'connection between a shape and a shape nested directly inside it was', 'connections between a shape and a shape nested directly inside it were')} left out of the views, as Archi’s exchange export does. The relationships are kept.`);
  if (t.viewReferences) issue(ctx, 'info', 'view-reference-as-label', `${plural(t.viewReferences, 'view reference is', 'view references are')} read as a label with the name of the view ${t.viewReferences === 1 ? 'it opens' : 'they open'}, as Archi’s exchange export does.`);
  if (t.appearance) issue(ctx, 'info', 'style-not-applied', `${plural(t.appearance, 'shape or connection has', 'shapes or connections have')} their own colours, fonts, line or figure settings. EnterArch draws views with its notation theme.`);
  if (t.features) issue(ctx, 'info', 'features-not-carried', `${plural(t.features, 'Archi feature setting', 'Archi feature settings')} (such as label expressions) ${t.features === 1 ? 'was' : 'were'} not imported.`);
  if (t.viewDetails) issue(ctx, 'info', 'view-details-not-carried', `Documentation or properties on ${plural(t.viewDetails, 'group, note or connection', 'groups, notes or connections')} in views ${t.viewDetails === 1 ? 'was' : 'were'} not imported.`);
  if (t.routing) issue(ctx, 'info', 'routing-not-carried', `${plural(t.routing, 'view uses', 'views use')} Archi’s automatic connection routing; EnterArch uses the bendpoints stored in the file.`);
  for (const [code, n] of ctx.perCode) {
    if (n > MAX_ISSUES_PER_CODE) ctx.issues.push({ severity: 'info', code: 'issues-truncated', message: `${n - MAX_ISSUES_PER_CODE} more “${code}” issue(s) are not listed.`, ids: [] });
  }
}

/* ── Public API ────────────────────────────────────────────────────────── */

export interface ArchiArchiveInfo {
  /** Entries under images/. */
  images: number;
  /** Entries other than model.xml and images/. */
  otherEntries: number;
}

export interface ArchiParseOptions {
  maxBytes?: number;
  domParser?: DomParserLike;
  /** Set when the text was read from an Archi archive. */
  archive?: ArchiArchiveInfo;
}

/** Parse the XML of an Archi model into a staging model with a loss report. Never throws on bad input. */
export function parseArchiModel(text: string, opts: ArchiParseOptions = {}): ParseResult {
  const detected: ParseResult['detected'] = { format: 'unknown', namespace: null, schemaVersion: null };
  const fail = (code: string, message: string): ParseResult => ({ ok: false, issues: [{ severity: 'error', code, message, ids: [] }], detected });
  try {
    if (typeof text === 'string' && text.startsWith('PK\u0003\u0004')) {
      return fail('archive-not-unpacked', 'This is an Archi archive (a zip file). Read it with parseArchiFile, which unpacks model.xml first.');
    }
    const xml = parseXmlDocument(text, { maxBytes: opts.maxBytes ?? DEFAULT_MAX_BYTES, domParser: opts.domParser, kind: 'Archi model files' });
    if (!xml.ok) return fail(xml.code, xml.message);
    const root = xml.root;
    detected.namespace = root.namespaceURI;
    detected.format = 'xml';
    if (root.localName !== 'model' || !isArchiNs(root.namespaceURI)) {
      const exchange = root.localName === 'model' && root.namespaceURI === 'http://www.opengroup.org/xsd/archimate/3.0/';
      return fail(
        'wrong-root',
        exchange
          ? 'This is an Open Group exchange file, not an Archi model file. Import it as an exchange file (.xml).'
          : `Not an Archi model file: expected an <archimate:model> root element in namespace ${ARCHI_NAMESPACE}, found <${root.localName}> in ${root.namespaceURI ? `namespace ${root.namespaceURI}` : 'no namespace'}.`,
      );
    }
    detected.format = ARCHI_FORMAT_NAME;
    const version = (root.getAttribute('version') ?? '').trim();
    detected.schemaVersion = version || null;
    const reopen = 'Open it in a current Archi (version 4 or later), save it, and import the saved file; Archi converts the model when it saves.';
    if (!version) return fail('unsupported-version', `This Archi model has no model version, so it was saved by a very old Archi (ArchiMate 1 or 2 era). ${reopen}`);
    if (!/^\d+(\.\d+)*$/.test(version)) return fail('unsupported-version', `This Archi model has model version “${version.slice(0, 20)}”, which EnterArch cannot read. ${reopen}`);
    if (compareVersions(version, MIN_VERSION) < 0) {
      return fail('unsupported-version', `This Archi model has model version ${version}, from Archi 3 or earlier (ArchiMate 2). EnterArch reads model version 4.0.0 and later (ArchiMate 3). ${reopen}`);
    }

    const ctx: Ctx = {
      issues: [],
      perCode: new Map(),
      ids: new Map(),
      tally: { prefixed: 0, appearance: 0, features: 0, imageRefs: 0, imageShapes: 0, viewDetails: 0, folderProperties: 0, nestedConnections: 0, detachedConnections: 0, propertyWithoutKey: 0, viewReferences: 0, extraProfiles: 0, routing: 0 },
      propertyKeys: new Map(),
      propertyDefinitions: [],
      profiles: new Map(),
      elementTypes: new Map(),
      relationshipIds: new Set(),
      diagrams: new Map(),
      pendingViews: [],
    };
    if (compareVersions(version, KNOWN_VERSION) > 0) {
      issue(ctx, 'info', 'newer-version', `The model was saved with model version ${version}, newer than the ${KNOWN_VERSION} this importer was written for. Anything it does not know is listed below.`);
    }
    const model = readModel(ctx, root, version);
    checkReferences(ctx, model);
    summarize(ctx, opts.archive);
    const ok = !ctx.issues.some((i) => i.severity === 'error');
    return { ok, model, issues: ctx.issues, detected };
  } catch (error) {
    return fail('internal-error', `The file could not be read: ${String((error as Error)?.message ?? error).slice(0, 200)}`);
  }
}

/** Unpacks model.xml from an Archi archive. */
export async function readArchiArchive(bytes: Uint8Array, opts: { maxBytes?: number } = {}): Promise<{ ok: true; xml: string; archive: ArchiArchiveInfo } | { ok: false; issue: ImportIssue }> {
  const fail = (code: string, message: string) => ({ ok: false as const, issue: { severity: 'error' as const, code, message, ids: [] } });
  try {
    const entries = listZipEntries(bytes);
    const model = entries.find((e) => e.name === 'model.xml');
    if (!model) return fail('archive-without-model', 'This zip file has no model.xml, so it is not an Archi model archive.');
    const images = entries.filter((e) => e.name.startsWith('images/') && !e.name.endsWith('/')).length;
    const otherEntries = entries.filter((e) => e !== model && !e.name.startsWith('images/') && !e.name.endsWith('/')).length;
    const data = await readZipEntry(bytes, model, opts.maxBytes ?? DEFAULT_MAX_BYTES);
    return { ok: true, xml: new TextDecoder('utf-8').decode(data), archive: { images, otherEntries } };
  } catch (error) {
    if (error instanceof ZipError) return fail(error.code, error.message);
    return fail('archive-damaged', `The archive could not be read: ${String((error as Error)?.message ?? error).slice(0, 200)}`);
  }
}

/** Reads an .archimate file from its bytes: plain XML, or an archive holding model.xml and images. */
export async function parseArchiFile(data: ArrayBuffer | Uint8Array, opts: Omit<ArchiParseOptions, 'archive'> = {}): Promise<ParseResult> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!isZip(bytes)) return parseArchiModel(new TextDecoder('utf-8').decode(bytes), opts);
  const unpacked = await readArchiArchive(bytes, opts);
  if (!unpacked.ok) return { ok: false, issues: [unpacked.issue], detected: { format: ARCHI_ARCHIVE_FORMAT_NAME, namespace: null, schemaVersion: null } };
  const result = parseArchiModel(unpacked.xml, { ...opts, archive: unpacked.archive });
  if (result.detected.format === ARCHI_FORMAT_NAME) result.detected.format = ARCHI_ARCHIVE_FORMAT_NAME;
  return result;
}
