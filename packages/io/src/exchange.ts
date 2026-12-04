import {
  EXCHANGE_NAMESPACE,
  type ExchangeConnection,
  type ExchangeElement,
  type ExchangeModel,
  type ExchangeNode,
  type ExchangeOrganizationItem,
  type ExchangeProperty,
  type ExchangePropertyDefinition,
  type ExchangeRelationship,
  type ExchangeView,
  type ImportIssue,
  type LangString,
  type ParseResult,
} from './types.ts';
import { EXCHANGE_SCHEMA_31_LOCATION } from './schema-pin.ts';
import {
  EXCHANGE_ACCESS_TYPES,
  EXCHANGE_CONNECTION_TYPES,
  EXCHANGE_CONTAINER_NODE_TYPES,
  EXCHANGE_NODE_TYPES,
  EXCHANGE_PROPERTY_TYPES,
  EXCHANGE_RELATIONSHIP_CONNECTION_TYPES,
  EXCHANGE_UNNAMED_ELEMENT_TYPES,
  EXCHANGE_VIEW_TYPES,
  isExchangeElementType,
  isExchangeRelationshipType,
} from './vocabulary.ts';
import {
  XML_NS,
  XSI_NS,
  childElements,
  escapeAttr,
  escapeText,
  ownAttributes,
  rootScope,
  serializeAttributes,
  serializeElement,
  sniffRoot,
  stripBom,
  textOf,
} from './xml.ts';

/**
 * Open Group Model Exchange File Format 3.1 adapter (PLAN.md 2.2).
 *
 * Reference checks (documented decision):
 * - errors (ok = false): duplicate identifiers; relationship source/target that is neither an
 *   element nor a relationship; propertyDefinitionRef without a property definition; missing
 *   identifiers or xsi:types on concepts. These are semantic references.
 * - warnings: view references (node elementRef, connection relationshipRef, connection
 *   source/target) and organization identifierRef that resolve to nothing. The affected
 *   occurrence is kept in the staging model and dropped by migration.
 *
 * Geometry: the 3.1 Diagram XSD defines node x/y (and bendpoint x/y) as measured from the
 * top-left corner of the diagram, so nested node coordinates are absolute. They are kept as
 * written.
 *
 * Unsupported but schema-valid content (metadata, viewpoint definitions, extension elements
 * and attributes from other namespaces, node/connection documentation, connection labels,
 * viewRefs, attachments, Label conceptRef/xpathPart, view viewpointRef, organization item
 * identifiers) is kept inert in `preserved`, keyed by a path naming its owner and slot, and
 * written back to the same place on export. The total is capped at PRESERVED_LIMIT characters.
 */

export const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
/** Cap on the total size (UTF-16 code units) of preserved XML per file. */
export const PRESERVED_LIMIT = 1024 * 1024;
/** Nesting limit for nodes, organization items and preserved fragments. */
const MAX_DEPTH = 64;
/** Issues listed per code before the rest are summarized. */
const MAX_ISSUES_PER_CODE = 200;

export const EXCHANGE_FORMAT_NAME = 'Open Group Model Exchange File Format';

const NS = EXCHANGE_NAMESPACE;
const ARCHIMATE_2_NAMESPACE = 'http://www.opengroup.org/xsd/archimate';
const ARCHI_NATIVE_NAMESPACE = 'http://www.archimatetool.com/archimate';

/* ── Paths for preserved content ───────────────────────────────────────── */

export const preservedPath = {
  model: 'model',
  element: (id: string) => `model/elements/element[@identifier='${id}']`,
  relationship: (id: string) => `model/relationships/relationship[@identifier='${id}']`,
  propertyDefinition: (id: string) => `model/propertyDefinitions/propertyDefinition[@identifier='${id}']`,
  item: (indices: number[]) => `model/organizations/${indices.map((i) => `item[${i + 1}]`).join('/')}`,
  view: (id: string) => `model/views/diagrams/view[@identifier='${id}']`,
  node: (viewId: string, id: string) => `model/views/diagrams/view[@identifier='${viewId}']//node[@identifier='${id}']`,
  connection: (viewId: string, id: string) => `model/views/diagrams/view[@identifier='${viewId}']/connection[@identifier='${id}']`,
};

/* ── Detection ─────────────────────────────────────────────────────────── */

/** True when the text looks like an Open Group exchange file (root <model> in the exchange namespace). */
export function isExchangeXml(text: string): boolean {
  if (typeof text !== 'string') return false;
  const root = sniffRoot(text);
  return Boolean(root && root.localName === 'model' && root.namespace === NS);
}

function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i += 1;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/* ── Parse ─────────────────────────────────────────────────────────────── */

interface Ctx {
  issues: ImportIssue[];
  perCode: Map<string, number>;
  ids: Map<string, string>;
  preserved: { path: string; xml: string }[];
  preservedIndex: Map<string, { path: string; xml: string }>;
  preservedTotal: number;
  preservedDropped: number;
  styled: string[];
  multiLanguage: Set<string>;
  propertyRefs: { ref: string; owner: string }[];
  orgRefs: { ref: string }[];
}

function issue(ctx: Ctx, severity: ImportIssue['severity'], code: string, message: string, ids: string[] = []): void {
  const n = (ctx.perCode.get(code) ?? 0) + 1;
  ctx.perCode.set(code, n);
  if (n <= MAX_ISSUES_PER_CODE) ctx.issues.push({ severity, code, message, ids });
}

function addPreserved(ctx: Ctx, path: string, xml: string, separator = ''): void {
  if (!xml) return;
  if (ctx.preservedTotal + xml.length > PRESERVED_LIMIT) {
    ctx.preservedDropped += 1;
    return;
  }
  ctx.preservedTotal += xml.length;
  const existing = ctx.preservedIndex.get(path);
  if (existing) existing.xml += separator + xml;
  else {
    const entry = { path, xml };
    ctx.preserved.push(entry);
    ctx.preservedIndex.set(path, entry);
  }
}

function preserveElement(ctx: Ctx, path: string, el: Element): void {
  try {
    addPreserved(ctx, path, serializeElement(el, rootScope(NS), MAX_DEPTH));
  } catch {
    issue(ctx, 'warning', 'preserved-too-deep', `Unsupported content <${el.localName}> at ${path} is nested too deeply and was not kept.`);
  }
}

/** Handles the attributes not read by the caller: keeps foreign-namespace (and listed) attributes inert. */
function preserveAttributes(ctx: Ctx, el: Element, path: string, known: string[], keep: string[] = []): void {
  const extra: Attr[] = [];
  for (const a of ownAttributes(el)) {
    if (!a.namespaceURI) {
      if (known.includes(a.localName)) continue;
      if (keep.includes(a.localName)) extra.push(a);
      else issue(ctx, 'warning', 'unsupported-attribute', `Attribute ${a.localName}="${a.value.slice(0, 80)}" on <${el.localName}> is not part of the exchange format and was dropped.`, ownerIds(el));
    } else if (a.namespaceURI === XSI_NS) {
      continue;
    } else {
      extra.push(a);
    }
  }
  if (extra.length) addPreserved(ctx, `${path}/@`, serializeAttributes(extra, rootScope(NS)), ' ');
}

function ownerIds(el: Element): string[] {
  const id = el.getAttribute('identifier');
  return id ? [id] : [];
}

function unsupportedChild(ctx: Ctx, parent: Element, child: Element): void {
  issue(
    ctx,
    'warning',
    'unsupported-content',
    `<${child.localName}> is not expected inside <${parent.localName}> in the exchange format and was dropped.`,
    ownerIds(parent),
  );
}

function readLang(el: Element): LangString {
  const value = textOf(el);
  return el.hasAttributeNS(XML_NS, 'lang') ? { value, lang: el.getAttributeNS(XML_NS, 'lang') ?? '' } : { value };
}

function noteLanguages(ctx: Ctx, id: string, ...lists: LangString[][]): void {
  for (const list of lists) {
    if (new Set(list.map((s) => s.lang ?? '')).size > 1) {
      ctx.multiLanguage.add(id);
      return;
    }
  }
}

function xsiType(el: Element): string | null {
  const raw = el.getAttributeNS(XSI_NS, 'type');
  if (raw === null) return null;
  const value = raw.trim();
  const colon = value.indexOf(':');
  if (colon < 0) return value;
  const prefix = value.slice(0, colon);
  return el.lookupNamespaceURI(prefix) === NS ? value.slice(colon + 1) : value;
}

function register(ctx: Ctx, id: string, kind: string): void {
  if (!/^[A-Za-z_À-￿][\w.\-·À-￿]*$/.test(id)) {
    issue(ctx, 'warning', 'invalid-identifier', `Identifier “${id.slice(0, 80)}” (${kind}) is not a valid XML ID; exports may not validate.`, [id]);
  }
  const prior = ctx.ids.get(id);
  if (prior) {
    issue(ctx, 'error', 'duplicate-identifier', `Identifier ${id} is used more than once (${prior} and ${kind}). Identifiers must be unique in the file.`, [id]);
    return;
  }
  ctx.ids.set(id, kind);
}

function readProperties(ctx: Ctx, el: Element, owner: string): ExchangeProperty[] {
  const out: ExchangeProperty[] = [];
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS || c.localName !== 'property') {
      unsupportedChild(ctx, el, c);
      continue;
    }
    const ref = c.getAttribute('propertyDefinitionRef') ?? '';
    const values: LangString[] = [];
    for (const v of childElements(c)) {
      if (v.namespaceURI === NS && v.localName === 'value') values.push(readLang(v));
      else unsupportedChild(ctx, c, v);
    }
    if (!ref) issue(ctx, 'error', 'missing-reference', `A property of ${owner || 'the model'} has no propertyDefinitionRef.`, owner ? [owner] : []);
    else ctx.propertyRefs.push({ ref, owner });
    noteLanguages(ctx, owner || 'model', values);
    out.push({ definitionRef: ref, values });
  }
  return out;
}

function readElement(ctx: Ctx, el: Element): ExchangeElement | null {
  const identifier = el.getAttribute('identifier') ?? '';
  const type = xsiType(el) ?? '';
  if (!identifier) {
    issue(ctx, 'error', 'missing-identifier', `An element${type ? ` of type ${type}` : ''} has no identifier and was skipped.`);
    return null;
  }
  register(ctx, identifier, 'element');
  const path = preservedPath.element(identifier);
  preserveAttributes(ctx, el, path, ['identifier']);
  const element: ExchangeElement = { identifier, type, names: [], documentation: [], properties: [] };
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) preserveElement(ctx, `${path}/#any`, c);
    else if (c.localName === 'name') element.names.push(readLang(c));
    else if (c.localName === 'documentation') element.documentation.push(readLang(c));
    else if (c.localName === 'properties') element.properties.push(...readProperties(ctx, c, identifier));
    else unsupportedChild(ctx, el, c);
  }
  if (!type) issue(ctx, 'error', 'missing-type', `Element ${identifier} has no xsi:type.`, [identifier]);
  else if (!isExchangeElementType(type)) issue(ctx, 'warning', 'unknown-type', `Element ${identifier} has type “${type}”, which is not an ArchiMate 3.x element type. It is kept for review; migration will ask what to do with it.`, [identifier]);
  if (type && !EXCHANGE_UNNAMED_ELEMENT_TYPES.includes(type) && element.names.length === 0) {
    issue(ctx, 'warning', 'missing-name', `Element ${identifier} (${type}) has no name; the schema requires one.`, [identifier]);
  }
  noteLanguages(ctx, identifier, element.names, element.documentation);
  return element;
}

function readRelationship(ctx: Ctx, el: Element): ExchangeRelationship | null {
  const identifier = el.getAttribute('identifier') ?? '';
  const type = xsiType(el) ?? '';
  if (!identifier) {
    issue(ctx, 'error', 'missing-identifier', `A relationship${type ? ` of type ${type}` : ''} has no identifier and was skipped.`);
    return null;
  }
  register(ctx, identifier, 'relationship');
  const path = preservedPath.relationship(identifier);
  preserveAttributes(ctx, el, path, ['identifier', 'source', 'target', 'accessType', 'isDirected', 'modifier']);
  const rel: ExchangeRelationship = {
    identifier,
    type,
    source: el.getAttribute('source') ?? '',
    target: el.getAttribute('target') ?? '',
    names: [],
    documentation: [],
    properties: [],
  };
  const access = el.getAttribute('accessType');
  if (access !== null) {
    const value = access.trim();
    if ((EXCHANGE_ACCESS_TYPES as readonly string[]).includes(value) && type === 'Access') rel.accessType = value as ExchangeRelationship['accessType'];
    else issue(ctx, 'warning', 'invalid-attribute', `accessType="${value.slice(0, 40)}" on relationship ${identifier} is not valid${type === 'Access' ? '' : ' on a non-access relationship'} and was dropped.`, [identifier]);
  }
  const directed = el.getAttribute('isDirected');
  if (directed !== null) {
    const value = directed.trim();
    if (type === 'Association' && ['true', '1', 'false', '0'].includes(value)) rel.isDirected = value === 'true' || value === '1';
    else issue(ctx, 'warning', 'invalid-attribute', `isDirected="${value.slice(0, 40)}" on relationship ${identifier} is not valid${type === 'Association' ? '' : ' on a non-association relationship'} and was dropped.`, [identifier]);
  }
  const modifier = el.getAttribute('modifier');
  if (modifier !== null) {
    if (type === 'Influence') rel.modifier = modifier;
    else issue(ctx, 'warning', 'invalid-attribute', `modifier on non-influence relationship ${identifier} was dropped.`, [identifier]);
  }
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) preserveElement(ctx, `${path}/#any`, c);
    else if (c.localName === 'name') rel.names.push(readLang(c));
    else if (c.localName === 'documentation') rel.documentation.push(readLang(c));
    else if (c.localName === 'properties') rel.properties.push(...readProperties(ctx, c, identifier));
    else unsupportedChild(ctx, el, c);
  }
  if (!type) issue(ctx, 'error', 'missing-type', `Relationship ${identifier} has no xsi:type.`, [identifier]);
  else if (!isExchangeRelationshipType(type)) issue(ctx, 'warning', 'unknown-type', `Relationship ${identifier} has type “${type}”, which is not an ArchiMate 3.x relationship type. It is kept for review.`, [identifier]);
  if (!rel.source || !rel.target) issue(ctx, 'error', 'missing-reference', `Relationship ${identifier} lacks a ${!rel.source ? 'source' : 'target'}.`, [identifier]);
  noteLanguages(ctx, identifier, rel.names, rel.documentation);
  return rel;
}

function readPropertyDefinition(ctx: Ctx, el: Element): ExchangePropertyDefinition | null {
  const identifier = el.getAttribute('identifier') ?? '';
  if (!identifier) {
    issue(ctx, 'error', 'missing-identifier', 'A property definition has no identifier and was skipped.');
    return null;
  }
  register(ctx, identifier, 'property definition');
  const path = preservedPath.propertyDefinition(identifier);
  preserveAttributes(ctx, el, path, ['identifier', 'type']);
  const rawType = (el.getAttribute('type') ?? '').trim();
  let type = rawType as ExchangePropertyDefinition['type'];
  if (!(EXCHANGE_PROPERTY_TYPES as readonly string[]).includes(rawType)) {
    issue(ctx, 'warning', 'invalid-attribute', `Property definition ${identifier} has data type “${rawType.slice(0, 40)}”; it is read as string.`, [identifier]);
    type = 'string';
  }
  const def: ExchangePropertyDefinition = { identifier, names: [], type };
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) preserveElement(ctx, `${path}/#any`, c);
    else if (c.localName === 'name') def.names.push(readLang(c));
    else if (c.localName === 'documentation') preserveElement(ctx, `${path}/documentation`, c);
    else unsupportedChild(ctx, el, c);
  }
  if (def.names.length === 0) issue(ctx, 'warning', 'missing-name', `Property definition ${identifier} has no name; its identifier is used as the property key.`, [identifier]);
  return def;
}

function readItem(ctx: Ctx, el: Element, indices: number[]): ExchangeOrganizationItem {
  const path = preservedPath.item(indices);
  const identifier = el.getAttribute('identifier');
  if (identifier) register(ctx, identifier, 'organization item');
  preserveAttributes(ctx, el, path, ['identifierRef'], ['identifier']);
  const item: ExchangeOrganizationItem = { labels: [], documentation: [], items: [] };
  const ref = el.getAttribute('identifierRef');
  if (ref !== null) {
    item.identifierRef = ref;
    ctx.orgRefs.push({ ref });
  }
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) preserveElement(ctx, `${path}/#any`, c);
    else if (c.localName === 'label') item.labels.push(readLang(c));
    else if (c.localName === 'documentation') item.documentation.push(readLang(c));
    else if (c.localName === 'item') {
      if (indices.length >= MAX_DEPTH) issue(ctx, 'warning', 'too-deep', `Organization items are nested more than ${MAX_DEPTH} levels deep; deeper items were dropped.`);
      else item.items.push(readItem(ctx, c, [...indices, item.items.length]));
    } else unsupportedChild(ctx, el, c);
  }
  return item;
}

function intAttr(ctx: Ctx, el: Element, name: string, min: number, fallback: number): number {
  const raw = el.getAttribute(name);
  const id = el.getAttribute('identifier') ?? '';
  if (raw === null || raw.trim() === '' || !Number.isFinite(Number(raw.trim()))) {
    issue(ctx, 'warning', 'invalid-geometry', `<${el.localName}${id ? ` ${id}` : ''}> has no valid ${name}; ${fallback} is used.`, id ? [id] : []);
    return fallback;
  }
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < min) {
    issue(ctx, 'warning', 'invalid-geometry', `<${el.localName}${id ? ` ${id}` : ''}> has ${name}="${raw.trim().slice(0, 20)}"; the schema expects ${min === 0 ? 'a non-negative' : 'a positive'} integer. Export rounds it.`, id ? [id] : []);
  }
  return n;
}

interface ViewScope {
  viewId: string;
  occurrences: Set<string>;
  connectionEnds: { id: string; source: string; target: string }[];
}

function readStyle(ctx: Ctx, el: Element, ownerId: string): string | undefined {
  try {
    const xml = serializeElement(el, rootScope(NS), MAX_DEPTH);
    ctx.styled.push(ownerId);
    return xml;
  } catch {
    issue(ctx, 'warning', 'preserved-too-deep', `The style of ${ownerId} is nested too deeply and was dropped.`, [ownerId]);
    return undefined;
  }
}

function readNode(ctx: Ctx, el: Element, scope: ViewScope, depth: number): ExchangeNode | null {
  const identifier = el.getAttribute('identifier') ?? '';
  if (!identifier) {
    issue(ctx, 'warning', 'missing-identifier', `A node in view ${scope.viewId} has no identifier and was dropped.`, [scope.viewId]);
    return null;
  }
  register(ctx, identifier, 'node');
  scope.occurrences.add(identifier);
  const path = preservedPath.node(scope.viewId, identifier);
  const elementRef = el.getAttribute('elementRef');
  let type = xsiType(el) ?? '';
  if (!type) {
    type = elementRef !== null ? 'Element' : 'Container';
    issue(ctx, 'warning', 'missing-type', `Node ${identifier} has no xsi:type; it is read as ${type}.`, [identifier]);
  } else if (!EXCHANGE_NODE_TYPES.includes(type)) {
    issue(ctx, 'warning', 'unknown-type', `Node ${identifier} has type “${type}”, which the exchange format does not define.`, [identifier]);
  }
  preserveAttributes(ctx, el, path, ['identifier', 'elementRef', 'x', 'y', 'w', 'h'], ['conceptRef', 'xpathPart']);
  const node: ExchangeNode = {
    identifier,
    type,
    x: intAttr(ctx, el, 'x', 0, 0),
    y: intAttr(ctx, el, 'y', 0, 0),
    w: intAttr(ctx, el, 'w', 1, 120),
    h: intAttr(ctx, el, 'h', 1, 55),
    labels: [],
    nodes: [],
  };
  if (elementRef !== null) node.elementRef = elementRef;
  if (type === 'Element' && !elementRef) issue(ctx, 'warning', 'missing-reference', `Element node ${identifier} has no elementRef.`, [identifier]);
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) {
      unsupportedChild(ctx, el, c);
      continue;
    }
    switch (c.localName) {
      case 'label':
        node.labels.push(readLang(c));
        break;
      case 'documentation':
      case 'viewRef':
        preserveElement(ctx, `${path}/${c.localName}`, c);
        break;
      case 'style': {
        const style = readStyle(ctx, c, identifier);
        if (style) node.styleXml = style;
        break;
      }
      case 'node': {
        if (!EXCHANGE_CONTAINER_NODE_TYPES.includes(type)) {
          issue(ctx, 'warning', 'unsupported-content', `${type} node ${identifier} cannot contain nodes; a nested node was dropped.`, [identifier]);
        } else if (depth >= MAX_DEPTH) {
          issue(ctx, 'warning', 'too-deep', `Nodes in view ${scope.viewId} are nested more than ${MAX_DEPTH} levels deep; deeper nodes were dropped.`, [scope.viewId]);
        } else {
          const child = readNode(ctx, c, scope, depth + 1);
          if (child) node.nodes.push(child);
        }
        break;
      }
      default:
        unsupportedChild(ctx, el, c);
    }
  }
  noteLanguages(ctx, identifier, node.labels);
  return node;
}

function readConnection(ctx: Ctx, el: Element, scope: ViewScope): ExchangeConnection | null {
  const identifier = el.getAttribute('identifier') ?? '';
  if (!identifier) {
    issue(ctx, 'warning', 'missing-identifier', `A connection in view ${scope.viewId} has no identifier and was dropped.`, [scope.viewId]);
    return null;
  }
  register(ctx, identifier, 'connection');
  scope.occurrences.add(identifier);
  const path = preservedPath.connection(scope.viewId, identifier);
  const relationshipRef = el.getAttribute('relationshipRef');
  let type = xsiType(el) ?? '';
  if (!type) {
    type = relationshipRef !== null ? 'Relationship' : 'Line';
    issue(ctx, 'warning', 'missing-type', `Connection ${identifier} has no xsi:type; it is read as ${type}.`, [identifier]);
  } else if (!EXCHANGE_CONNECTION_TYPES.includes(type)) {
    issue(ctx, 'warning', 'unknown-type', `Connection ${identifier} has type “${type}”, which the exchange format does not define.`, [identifier]);
  }
  preserveAttributes(ctx, el, path, ['identifier', 'relationshipRef', 'source', 'target']);
  const conn: ExchangeConnection = {
    identifier,
    type,
    source: el.getAttribute('source') ?? '',
    target: el.getAttribute('target') ?? '',
    bendpoints: [],
  };
  if (relationshipRef !== null) conn.relationshipRef = relationshipRef;
  if (EXCHANGE_RELATIONSHIP_CONNECTION_TYPES.includes(type) && !relationshipRef) {
    issue(ctx, 'warning', 'missing-reference', `Connection ${identifier} has no relationshipRef.`, [identifier]);
  }
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) {
      unsupportedChild(ctx, el, c);
      continue;
    }
    switch (c.localName) {
      case 'label':
      case 'documentation':
      case 'viewRef':
      case 'sourceAttachment':
      case 'targetAttachment':
        preserveElement(ctx, `${path}/${c.localName}`, c);
        break;
      case 'style': {
        const style = readStyle(ctx, c, identifier);
        if (style) conn.styleXml = style;
        break;
      }
      case 'bendpoint':
        conn.bendpoints.push({ x: intAttr(ctx, c, 'x', 0, 0), y: intAttr(ctx, c, 'y', 0, 0) });
        break;
      default:
        unsupportedChild(ctx, el, c);
    }
  }
  scope.connectionEnds.push({ id: identifier, source: conn.source, target: conn.target });
  return conn;
}

function readView(ctx: Ctx, el: Element): ExchangeView | null {
  const identifier = el.getAttribute('identifier') ?? '';
  if (!identifier) {
    issue(ctx, 'error', 'missing-identifier', 'A view has no identifier and was skipped.');
    return null;
  }
  register(ctx, identifier, 'view');
  const path = preservedPath.view(identifier);
  const type = xsiType(el) ?? 'Diagram';
  if (!EXCHANGE_VIEW_TYPES.includes(type)) issue(ctx, 'warning', 'unknown-type', `View ${identifier} has type “${type}”; only Diagram is defined.`, [identifier]);
  preserveAttributes(ctx, el, path, ['identifier', 'viewpoint'], ['viewpointRef']);
  const view: ExchangeView = { identifier, type, names: [], documentation: [], properties: [], nodes: [], connections: [] };
  const viewpoint = el.getAttribute('viewpoint');
  if (viewpoint !== null) view.viewpoint = viewpoint;
  const scope: ViewScope = { viewId: identifier, occurrences: new Set(), connectionEnds: [] };
  for (const c of childElements(el)) {
    if (c.namespaceURI !== NS) {
      preserveElement(ctx, `${path}/#any`, c);
      continue;
    }
    switch (c.localName) {
      case 'name':
        view.names.push(readLang(c));
        break;
      case 'documentation':
        view.documentation.push(readLang(c));
        break;
      case 'properties':
        view.properties.push(...readProperties(ctx, c, identifier));
        break;
      case 'node': {
        const node = readNode(ctx, c, scope, 0);
        if (node) view.nodes.push(node);
        break;
      }
      case 'connection': {
        const conn = readConnection(ctx, c, scope);
        if (conn) view.connections.push(conn);
        break;
      }
      default:
        unsupportedChild(ctx, el, c);
    }
  }
  if (view.names.length === 0) issue(ctx, 'warning', 'missing-name', `View ${identifier} has no name; the schema requires one.`, [identifier]);
  for (const end of scope.connectionEnds) {
    for (const [label, ref] of [['source', end.source], ['target', end.target]] as const) {
      if (ref && !scope.occurrences.has(ref)) {
        issue(ctx, 'warning', 'dangling-view-reference', `Connection ${end.id} in view ${identifier} has ${label} ${ref}, which is not a node or connection of that view.`, [end.id]);
      }
    }
  }
  noteLanguages(ctx, identifier, view.names, view.documentation);
  return view;
}

const MODEL_ORDER = ['name', 'documentation', 'properties', 'metadata', 'elements', 'relationships', 'organizations', 'propertyDefinitions', 'views'];

function readModel(ctx: Ctx, root: Element): ExchangeModel {
  const identifier = root.getAttribute('identifier') ?? '';
  if (!identifier) issue(ctx, 'error', 'missing-identifier', 'The <model> element has no identifier.');
  else register(ctx, identifier, 'model');
  preserveAttributes(ctx, root, preservedPath.model, ['identifier', 'version']);
  const model: ExchangeModel = {
    identifier,
    names: [],
    documentation: [],
    properties: [],
    propertyDefinitions: [],
    elements: [],
    relationships: [],
    organizations: [],
    views: [],
    preserved: ctx.preserved,
  };
  const version = root.getAttribute('version');
  if (version !== null) model.version = version;
  let lastOrder = -1;
  let orderWarned = false;
  let organizationBlocks = 0;
  for (const c of childElements(root)) {
    if (c.namespaceURI !== NS) {
      preserveElement(ctx, `${preservedPath.model}/#any`, c);
      continue;
    }
    const order = MODEL_ORDER.indexOf(c.localName);
    if (order >= 0) {
      if (order < lastOrder && !orderWarned) {
        issue(ctx, 'warning', 'schema-order', `<${c.localName}> appears after content the schema places later; the file is not schema-valid. Export writes schema order.`);
        orderWarned = true;
      }
      lastOrder = Math.max(lastOrder, order);
    }
    switch (c.localName) {
      case 'name':
        model.names.push(readLang(c));
        break;
      case 'documentation':
        model.documentation.push(readLang(c));
        break;
      case 'properties':
        model.properties.push(...readProperties(ctx, c, ''));
        break;
      case 'metadata':
        preserveElement(ctx, `${preservedPath.model}/metadata`, c);
        break;
      case 'elements':
        for (const e of childElements(c)) {
          if (e.namespaceURI === NS && e.localName === 'element') {
            const element = readElement(ctx, e);
            if (element) model.elements.push(element);
          } else unsupportedChild(ctx, c, e);
        }
        break;
      case 'relationships':
        for (const r of childElements(c)) {
          if (r.namespaceURI === NS && r.localName === 'relationship') {
            const rel = readRelationship(ctx, r);
            if (rel) model.relationships.push(rel);
          } else unsupportedChild(ctx, c, r);
        }
        break;
      case 'organizations':
        organizationBlocks += 1;
        for (const i of childElements(c)) {
          if (i.namespaceURI === NS && i.localName === 'item') model.organizations.push(readItem(ctx, i, [model.organizations.length]));
          else unsupportedChild(ctx, c, i);
        }
        break;
      case 'propertyDefinitions':
        for (const p of childElements(c)) {
          if (p.namespaceURI === NS && p.localName === 'propertyDefinition') {
            const def = readPropertyDefinition(ctx, p);
            if (def) model.propertyDefinitions.push(def);
          } else unsupportedChild(ctx, c, p);
        }
        break;
      case 'views':
        for (const v of childElements(c)) {
          if (v.namespaceURI === NS && v.localName === 'viewpoints') preserveElement(ctx, `${preservedPath.model}/views/viewpoints`, v);
          else if (v.namespaceURI === NS && v.localName === 'diagrams') {
            for (const d of childElements(v)) {
              if (d.namespaceURI === NS && d.localName === 'view') {
                const view = readView(ctx, d);
                if (view) model.views.push(view);
              } else unsupportedChild(ctx, v, d);
            }
          } else unsupportedChild(ctx, c, v);
        }
        break;
      default:
        unsupportedChild(ctx, root, c);
    }
  }
  if (organizationBlocks > 1) {
    issue(ctx, 'info', 'organizations-merged', `The file has ${organizationBlocks} <organizations> blocks; their items are kept in one list and exported as one block.`);
  }
  if (model.names.length === 0) issue(ctx, 'warning', 'missing-name', 'The model has no name; the schema requires one.');
  noteLanguages(ctx, identifier || 'model', model.names, model.documentation);
  return model;
}

function checkReferences(ctx: Ctx, model: ExchangeModel): void {
  const elements = new Set(model.elements.map((e) => e.identifier));
  const relationships = new Set(model.relationships.map((r) => r.identifier));
  const definitions = new Set(model.propertyDefinitions.map((p) => p.identifier));
  for (const r of model.relationships) {
    for (const [label, ref] of [['source', r.source], ['target', r.target]] as const) {
      if (ref && !elements.has(ref) && !relationships.has(ref)) {
        issue(ctx, 'error', 'dangling-reference', `Relationship ${r.identifier} has ${label} ${ref}, which is not an element or relationship in the file.`, [r.identifier]);
      }
    }
  }
  for (const p of ctx.propertyRefs) {
    if (!definitions.has(p.ref)) {
      issue(ctx, 'error', 'dangling-reference', `A property of ${p.owner || 'the model'} refers to property definition ${p.ref}, which is not defined.`, p.owner ? [p.owner] : []);
    }
  }
  const visit = (nodes: ExchangeNode[]) => {
    for (const n of nodes) {
      if (n.elementRef !== undefined && !elements.has(n.elementRef)) {
        issue(ctx, 'warning', 'dangling-view-reference', `Node ${n.identifier} shows ${n.elementRef}, which is not an element in the file.`, [n.identifier]);
      }
      visit(n.nodes);
    }
  };
  for (const v of model.views) {
    visit(v.nodes);
    for (const c of v.connections) {
      if (c.relationshipRef !== undefined && !relationships.has(c.relationshipRef)) {
        issue(ctx, 'warning', 'dangling-view-reference', `Connection ${c.identifier} shows ${c.relationshipRef}, which is not a relationship in the file.`, [c.identifier]);
      }
    }
  }
  for (const o of ctx.orgRefs) {
    if (!ctx.ids.has(o.ref)) issue(ctx, 'warning', 'dangling-view-reference', `An organization item refers to ${o.ref}, which is not in the file.`, []);
  }
}

function summarize(ctx: Ctx): void {
  if (ctx.preservedDropped > 0) {
    issue(ctx, 'warning', 'preserved-limit', `${ctx.preservedDropped} unsupported XML fragment(s) exceeded the ${PRESERVED_LIMIT.toLocaleString('en')}-character limit for preserved content and were dropped; they will be missing from an export.`);
  }
  if (ctx.preserved.length > 0) {
    const kinds = [...new Set(ctx.preserved.map((p) => p.path.slice(p.path.lastIndexOf('/') + 1)))]
      .map((s) => ({ '#any': 'extensions', '@': 'attributes' })[s] ?? s)
      .sort();
    issue(ctx, 'info', 'preserved-content', `Kept ${ctx.preserved.length} group(s) of content EnterArch does not interpret (${kinds.join(', ')}) inert, for export only.`);
  }
  if (ctx.styled.length > 0) {
    issue(ctx, 'info', 'style-not-applied', `${ctx.styled.length} node(s) or connection(s) carry styles. They are kept for export; EnterArch draws with its notation theme.`, ctx.styled);
  }
  if (ctx.multiLanguage.size > 0) {
    issue(ctx, 'info', 'multi-language', `${ctx.multiLanguage.size} item(s) have text in more than one language; all values are kept.`, [...ctx.multiLanguage]);
  }
  for (const [code, n] of ctx.perCode) {
    if (n > MAX_ISSUES_PER_CODE) ctx.issues.push({ severity: 'info', code: 'issues-truncated', message: `${n - MAX_ISSUES_PER_CODE} more “${code}” issue(s) are not listed.`, ids: [] });
  }
}

type DomParserLike = { parseFromString(text: string, type: string): Document };

/** Parse an exchange file into a staging model with a loss report. Never throws on bad input. */
export function parseExchangeXml(text: string, opts: { maxBytes?: number; domParser?: DomParserLike } = {}): ParseResult {
  const detected: ParseResult['detected'] = { format: 'unknown', namespace: null, schemaVersion: null };
  const fail = (code: string, message: string): ParseResult => ({ ok: false, issues: [{ severity: 'error', code, message, ids: [] }], detected });
  try {
    if (typeof text !== 'string') return fail('not-text', 'The input is not text.');
    const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    if (text.length > maxBytes || (text.length * 3 > maxBytes && utf8Length(text) > maxBytes)) {
      const limit = maxBytes >= 1024 * 1024 ? `${Math.round(maxBytes / 1024 / 1024)} MB` : `${maxBytes} bytes`;
      return fail('too-large', `The file is larger than the ${limit} import limit.`);
    }
    const source = stripBom(text);
    if (/<!DOCTYPE/i.test(source) || /<!ENTITY/i.test(source)) {
      return fail(
        'doctype-forbidden',
        'The file contains a DOCTYPE or entity declaration. EnterArch refuses these for security (entity expansion, external resources); exchange files never need them.',
      );
    }
    if (source.trim() === '') return fail('not-xml', 'The file is empty.');
    let parser: DomParserLike | undefined = opts.domParser;
    if (!parser) {
      const Ctor = (globalThis as { DOMParser?: new () => DomParserLike }).DOMParser;
      if (!Ctor) return fail('no-xml-parser', 'No XML parser is available in this environment.');
      parser = new Ctor();
    }
    let doc: Document;
    try {
      doc = parser.parseFromString(source, 'application/xml');
    } catch (error) {
      return fail('not-xml', `The file is not well-formed XML: ${String((error as Error)?.message ?? error).slice(0, 200)}`);
    }
    const errors = Array.from(doc.getElementsByTagNameNS('*', 'parsererror')).filter(
      (e) => e.namespaceURI === null || e.namespaceURI === 'http://www.mozilla.org/newlayout/xml/parsererror.xml' || e.namespaceURI === 'http://www.w3.org/1999/xhtml',
    );
    const root = doc.documentElement;
    if (!root || errors.length > 0) {
      const detail = (errors[0]?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      return fail('not-xml', `The file is not well-formed XML${detail ? `: ${detail}` : '.'}`);
    }
    detected.namespace = root.namespaceURI;
    detected.format = 'xml';
    if (root.namespaceURI === ARCHI_NATIVE_NAMESPACE) {
      detected.format = 'archi-native';
      return fail('archi-native', 'This is an Archi model file (.archimate), not an Open Group exchange file. Import it as an Archi model: Projects → Import file reads .archimate files.');
    }
    if (root.localName === 'model' && root.namespaceURI === ARCHIMATE_2_NAMESPACE) {
      detected.format = 'Open Group Model Exchange File Format 2.x';
      detected.schemaVersion = '2.x';
      return fail('unsupported-version', 'This is an ArchiMate 2.x exchange file (namespace http://www.opengroup.org/xsd/archimate). Only the 3.x exchange format (namespace http://www.opengroup.org/xsd/archimate/3.0/) is supported.');
    }
    if (root.localName !== 'model' || root.namespaceURI !== NS) {
      return fail(
        'wrong-root',
        `Not an Open Group exchange file: expected a <model> root element in namespace ${NS}, found <${root.localName}> in ${root.namespaceURI ? `namespace ${root.namespaceURI}` : 'no namespace'}.`,
      );
    }
    detected.format = EXCHANGE_FORMAT_NAME;
    // xsi:schemaLocation holds "namespace location" pairs; the version is read from the locations.
    const locations = (root.getAttributeNS(XSI_NS, 'schemaLocation') ?? '').trim().split(/\s+/).filter((_, i) => i % 2 === 1);
    const hinted = locations.map((l) => /\/archimate\/(3\.\d)\//.exec(l)?.[1]).find(Boolean);
    detected.schemaVersion = hinted ?? '3.x';

    const ctx: Ctx = {
      issues: [],
      perCode: new Map(),
      ids: new Map(),
      preserved: [],
      preservedIndex: new Map(),
      preservedTotal: 0,
      preservedDropped: 0,
      styled: [],
      multiLanguage: new Set(),
      propertyRefs: [],
      orgRefs: [],
    };
    if (hinted && hinted !== '3.1') {
      issue(ctx, 'info', 'schema-version', `The file names exchange schema ${hinted}; it is read and validated with the pinned 3.1 schema, which shares its namespace.`);
    }
    const model = readModel(ctx, root);
    checkReferences(ctx, model);
    summarize(ctx);
    const ok = !ctx.issues.some((i) => i.severity === 'error');
    return { ok, model, issues: ctx.issues, detected };
  } catch (error) {
    return fail('internal-error', `The file could not be read: ${String((error as Error)?.message ?? error).slice(0, 200)}`);
  }
}

/* ── Serialize ─────────────────────────────────────────────────────────── */

class Writer {
  lines: string[] = [];
  line(depth: number, text: string): void {
    this.lines.push(`${'  '.repeat(depth)}${text}`);
  }
}

function attrs(pairs: [string, string | undefined][], extra?: string): string {
  const parts = pairs.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}="${escapeAttr(v!)}"`);
  if (extra) parts.push(extra);
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function langLine(w: Writer, depth: number, tag: string, s: LangString): void {
  const lang = s.lang !== undefined ? ` xml:lang="${escapeAttr(s.lang)}"` : '';
  w.line(depth, `<${tag}${lang}>${escapeText(s.value)}</${tag}>`);
}

const coord = (n: number) => String(Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
const size = (n: number) => String(Number.isFinite(n) ? Math.max(1, Math.round(n)) : 1);

/** Deterministic, schema-ordered serialization of a staging model. */
export function serializeExchangeXml(model: ExchangeModel): string {
  const preserved = new Map<string, string>();
  for (const p of model.preserved ?? []) {
    const prior = preserved.get(p.path);
    preserved.set(p.path, prior === undefined ? p.xml : p.path.endsWith('/@') ? `${prior} ${p.xml}` : prior + p.xml);
  }
  const slot = (w: Writer, depth: number, path: string) => {
    const xml = preserved.get(path);
    if (xml) w.line(depth, xml);
  };
  const attrSlot = (path: string) => preserved.get(`${path}/@`) || undefined;
  const w = new Writer();

  const properties = (depth: number, list: ExchangeProperty[]) => {
    if (!list.length) return;
    w.line(depth, '<properties>');
    for (const p of list) {
      w.line(depth + 1, `<property${attrs([['propertyDefinitionRef', p.definitionRef]])}>`);
      for (const v of p.values) langLine(w, depth + 2, 'value', v);
      w.line(depth + 1, '</property>');
    }
    w.line(depth, '</properties>');
  };

  /** Writes `<tag attrs>` + body + `</tag>`, or a self-closing tag when the body is empty. */
  const block = (depth: number, tag: string, attrText: string, body: () => void) => {
    const start = w.lines.length;
    body();
    if (w.lines.length === start) w.line(depth, `<${tag}${attrText}/>`);
    else {
      w.lines.splice(start, 0, `${'  '.repeat(depth)}<${tag}${attrText}>`);
      w.line(depth, `</${tag}>`);
    }
  };

  w.lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  const rootAttrs = attrs(
    [
      ['xmlns', EXCHANGE_NAMESPACE],
      ['xmlns:xsi', XSI_NS],
      ['xsi:schemaLocation', `${EXCHANGE_NAMESPACE} ${EXCHANGE_SCHEMA_31_LOCATION}`],
      ['identifier', model.identifier],
      ['version', model.version],
    ],
    attrSlot(preservedPath.model),
  );
  block(0, 'model', rootAttrs, () => {
    for (const s of model.names) langLine(w, 1, 'name', s);
    for (const s of model.documentation) langLine(w, 1, 'documentation', s);
    slot(w, 1, `${preservedPath.model}/#any`);
    properties(1, model.properties);
    slot(w, 1, `${preservedPath.model}/metadata`);

    if (model.elements.length) {
      w.line(1, '<elements>');
      for (const e of model.elements) {
        const path = preservedPath.element(e.identifier);
        block(2, 'element', attrs([['identifier', e.identifier], ['xsi:type', e.type]], attrSlot(path)), () => {
          for (const s of e.names) langLine(w, 3, 'name', s);
          for (const s of e.documentation) langLine(w, 3, 'documentation', s);
          slot(w, 3, `${path}/#any`);
          properties(3, e.properties);
        });
      }
      w.line(1, '</elements>');
    }

    if (model.relationships.length) {
      w.line(1, '<relationships>');
      for (const r of model.relationships) {
        const path = preservedPath.relationship(r.identifier);
        const a = attrs(
          [
            ['identifier', r.identifier],
            ['source', r.source],
            ['target', r.target],
            ['xsi:type', r.type],
            ['accessType', r.accessType],
            ['isDirected', r.isDirected === undefined ? undefined : String(r.isDirected)],
            ['modifier', r.modifier],
          ],
          attrSlot(path),
        );
        block(2, 'relationship', a, () => {
          for (const s of r.names) langLine(w, 3, 'name', s);
          for (const s of r.documentation) langLine(w, 3, 'documentation', s);
          slot(w, 3, `${path}/#any`);
          properties(3, r.properties);
        });
      }
      w.line(1, '</relationships>');
    }

    if (model.organizations.length) {
      const item = (depth: number, it: ExchangeOrganizationItem, indices: number[]) => {
        const path = preservedPath.item(indices);
        block(depth, 'item', attrs([['identifierRef', it.identifierRef]], attrSlot(path)), () => {
          for (const s of it.labels) langLine(w, depth + 1, 'label', s);
          for (const s of it.documentation) langLine(w, depth + 1, 'documentation', s);
          it.items.forEach((child, i) => item(depth + 1, child, [...indices, i]));
          slot(w, depth + 1, `${path}/#any`);
        });
      };
      w.line(1, '<organizations>');
      model.organizations.forEach((it, i) => item(2, it, [i]));
      w.line(1, '</organizations>');
    }

    if (model.propertyDefinitions.length) {
      w.line(1, '<propertyDefinitions>');
      for (const d of model.propertyDefinitions) {
        const path = preservedPath.propertyDefinition(d.identifier);
        block(2, 'propertyDefinition', attrs([['identifier', d.identifier], ['type', d.type]], attrSlot(path)), () => {
          for (const s of d.names) langLine(w, 3, 'name', s);
          slot(w, 3, `${path}/documentation`);
          slot(w, 3, `${path}/#any`);
        });
      }
      w.line(1, '</propertyDefinitions>');
    }

    const viewpoints = preserved.get(`${preservedPath.model}/views/viewpoints`);
    if (viewpoints || model.views.length) {
      w.line(1, '<views>');
      if (viewpoints) w.line(2, viewpoints);
      if (model.views.length) {
        w.line(2, '<diagrams>');
        for (const v of model.views) {
          const vpath = preservedPath.view(v.identifier);
          const node = (depth: number, n: ExchangeNode) => {
            const npath = preservedPath.node(v.identifier, n.identifier);
            const a = attrs(
              [
                ['identifier', n.identifier],
                ['elementRef', n.elementRef],
                ['xsi:type', n.type],
                ['x', coord(n.x)],
                ['y', coord(n.y)],
                ['w', size(n.w)],
                ['h', size(n.h)],
              ],
              attrSlot(npath),
            );
            block(depth, 'node', a, () => {
              for (const s of n.labels) langLine(w, depth + 1, 'label', s);
              slot(w, depth + 1, `${npath}/documentation`);
              if (n.styleXml) w.line(depth + 1, n.styleXml);
              slot(w, depth + 1, `${npath}/viewRef`);
              for (const child of n.nodes) node(depth + 1, child);
            });
          };
          block(3, 'view', attrs([['identifier', v.identifier], ['xsi:type', v.type || 'Diagram'], ['viewpoint', v.viewpoint]], attrSlot(vpath)), () => {
            for (const s of v.names) langLine(w, 4, 'name', s);
            for (const s of v.documentation) langLine(w, 4, 'documentation', s);
            slot(w, 4, `${vpath}/#any`);
            properties(4, v.properties);
            for (const n of v.nodes) node(4, n);
            for (const c of v.connections) {
              const cpath = preservedPath.connection(v.identifier, c.identifier);
              const a = attrs(
                [
                  ['identifier', c.identifier],
                  ['relationshipRef', c.relationshipRef],
                  ['xsi:type', c.type],
                  ['source', c.source || undefined],
                  ['target', c.target || undefined],
                ],
                attrSlot(cpath),
              );
              block(4, 'connection', a, () => {
                slot(w, 5, `${cpath}/label`);
                slot(w, 5, `${cpath}/documentation`);
                if (c.styleXml) w.line(5, c.styleXml);
                slot(w, 5, `${cpath}/viewRef`);
                slot(w, 5, `${cpath}/sourceAttachment`);
                for (const b of c.bendpoints) w.line(5, `<bendpoint x="${coord(b.x)}" y="${coord(b.y)}"/>`);
                slot(w, 5, `${cpath}/targetAttachment`);
              });
            }
          });
        }
        w.line(2, '</diagrams>');
      }
      w.line(1, '</views>');
    }
  });
  return `${w.lines.join('\n')}\n`;
}
