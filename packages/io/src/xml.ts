/**
 * Small, dependency-free XML helpers for the exchange adapter: escaping, a canonical
 * serializer for preserved DOM fragments, and a cheap root-element sniffer.
 * Output is built as strings (no XMLSerializer) so it is deterministic everywhere.
 */

export const XSI_NS = 'http://www.w3.org/2001/XMLSchema-instance';
export const XML_NS = 'http://www.w3.org/XML/1998/namespace';
export const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;

/** Characters that XML 1.0 cannot carry, even as character references (incl. lone surrogates). */
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function clean(value: string): string {
  return value.replace(INVALID_XML_CHARS, '�');
}

/** Escape character data. CR is written as a reference so that parsers do not normalize it away. */
export function escapeText(value: string): string {
  return clean(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
}

/** Escape an attribute value (double-quoted). Whitespace controls survive attribute-value normalization. */
export function escapeAttr(value: string): string {
  return clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

/** Namespace scope used when a preserved fragment is written: the exporter's root declarations. */
export function rootScope(defaultNamespace: string): Map<string, string> {
  return new Map<string, string>([
    ['', defaultNamespace],
    ['xsi', XSI_NS],
    ['xml', XML_NS],
  ]);
}

function qname(prefix: string | null, local: string): string {
  return prefix ? `${prefix}:${local}` : local;
}

/** Attributes of an element other than namespace declarations, in document order. */
export function ownAttributes(el: Element): Attr[] {
  const out: Attr[] = [];
  for (let i = 0; i < el.attributes.length; i += 1) {
    const a = el.attributes[i];
    if (a.namespaceURI === XMLNS_NS || a.name === 'xmlns' || a.name.startsWith('xmlns:')) continue;
    out.push(a);
  }
  return out;
}

/**
 * Serializes attributes as `name="value"` pairs, adding the namespace declarations that
 * `scope` lacks (and recording them in `scope`). Used for preserved attribute slots.
 */
export function serializeAttributes(attrs: Attr[], scope: Map<string, string>): string {
  const decls: string[] = [];
  const parts: string[] = [];
  for (const a of attrs) {
    const prefix = a.prefix ?? '';
    if (prefix && a.namespaceURI && scope.get(prefix) !== a.namespaceURI) {
      scope.set(prefix, a.namespaceURI);
      decls.push(`xmlns:${prefix}="${escapeAttr(a.namespaceURI)}"`);
    }
    parts.push(`${qname(a.prefix, a.localName)}="${escapeAttr(a.value)}"`);
  }
  return [...decls.sort(), ...parts].join(' ');
}

function hasElementChild(el: Element): boolean {
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === ELEMENT_NODE) return true;
  return false;
}

/**
 * Canonical, compact serialization of a DOM element subtree:
 * - namespace declarations are emitted only where the in-scope binding differs (sorted);
 * - attributes keep document order; comments and processing instructions are dropped;
 * - whitespace-only text is dropped in element-only content and kept elsewhere;
 * - CDATA is written as escaped text.
 * Re-parsing and re-serializing the result yields the same string, which makes preserved
 * fragments stable across round trips. Throws a RangeError beyond `maxDepth`.
 */
export function serializeElement(el: Element, scope: Map<string, string>, maxDepth = 64, depth = 0): string {
  if (depth > maxDepth) throw new RangeError('Preserved XML is nested too deeply.');
  const local = new Map(scope);
  const decls: string[] = [];
  const prefix = el.prefix ?? '';
  const ns = el.namespaceURI ?? '';
  if (local.get(prefix) !== ns) {
    local.set(prefix, ns);
    decls.push(prefix ? `xmlns:${prefix}="${escapeAttr(ns)}"` : `xmlns="${escapeAttr(ns)}"`);
  }
  const attrs = ownAttributes(el);
  const attrText = serializeAttributes(attrs, local);
  const head = [qname(el.prefix, el.localName), ...decls.sort(), ...(attrText ? [attrText] : [])].join(' ');
  const elementOnly = hasElementChild(el);
  let body = '';
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === ELEMENT_NODE) body += serializeElement(n as Element, local, maxDepth, depth + 1);
    else if (n.nodeType === TEXT_NODE || n.nodeType === CDATA_SECTION_NODE) {
      const data = (n as CharacterData).data;
      if (elementOnly && data.trim() === '') continue;
      body += escapeText(data);
    }
  }
  const name = qname(el.prefix, el.localName);
  return body === '' ? `<${head}/>` : `<${head}>${body}</${name}>`;
}

/** Strips a leading byte order mark. */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Cheap sniff of the root start tag without a DOM: skips the XML declaration, comments and
 * processing instructions, then reads the first element's name and namespace declarations.
 * Returns null when no start tag is found in the first 64 KiB.
 */
export function sniffRoot(text: string): { prefix: string | null; localName: string; namespace: string | null; hasDoctype: boolean } | null {
  const head = stripBom(text).slice(0, 65536);
  let i = 0;
  let hasDoctype = false;
  while (i < head.length) {
    const lt = head.indexOf('<', i);
    if (lt < 0) return null;
    if (head.startsWith('<?', lt)) {
      const end = head.indexOf('?>', lt + 2);
      if (end < 0) return null;
      i = end + 2;
      continue;
    }
    if (head.startsWith('<!--', lt)) {
      const end = head.indexOf('-->', lt + 4);
      if (end < 0) return null;
      i = end + 3;
      continue;
    }
    if (head.startsWith('<!', lt)) {
      hasDoctype = true;
      const end = head.indexOf('>', lt + 2);
      if (end < 0) return null;
      i = end + 1;
      continue;
    }
    const m = /^<([A-Za-z_][\w.\-]*)(?::([A-Za-z_][\w.\-]*))?/.exec(head.slice(lt));
    if (!m) return null;
    const prefix = m[2] ? m[1] : null;
    const localName = m[2] ?? m[1];
    const close = head.indexOf('>', lt);
    const tag = close < 0 ? head.slice(lt) : head.slice(lt, close);
    const nsAttr = prefix ? `xmlns:${prefix}` : 'xmlns';
    const re = new RegExp(`\\s${nsAttr.replace(/[.]/g, '\\.')}\\s*=\\s*("([^"]*)"|'([^']*)')`);
    const nm = re.exec(tag);
    return { prefix, localName, namespace: nm ? (nm[2] ?? nm[3] ?? '') : null, hasDoctype };
  }
  return null;
}

/** Child elements of `el` in document order. */
export function childElements(el: Element): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === ELEMENT_NODE) out.push(n as Element);
  return out;
}

/** Concatenated character data of an element (text and CDATA, descendants included). */
export function textOf(el: Element): string {
  return el.textContent ?? '';
}

/* ── Hardened document parse (shared by the import adapters) ───────────── */

export type DomParserLike = { parseFromString(text: string, type: string): Document };

/** UTF-8 length of a string without encoding it. */
export function utf8ByteLength(text: string): number {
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

export type XmlParseOutcome = { ok: true; root: Element } | { ok: false; code: string; message: string };

/**
 * Parses untrusted XML with the same safeguards as the exchange adapter: a size limit, refusal of
 * any DOCTYPE or entity declaration (no entity expansion, no external resources), and
 * well-formedness via the platform DOMParser. `kind` names the files in messages ("Archi model files").
 */
export function parseXmlDocument(text: string, opts: { maxBytes: number; domParser?: DomParserLike; kind: string }): XmlParseOutcome {
  const fail = (code: string, message: string): XmlParseOutcome => ({ ok: false, code, message });
  if (typeof text !== 'string') return fail('not-text', 'The input is not text.');
  const { maxBytes } = opts;
  if (text.length > maxBytes || (text.length * 3 > maxBytes && utf8ByteLength(text) > maxBytes)) {
    const limit = maxBytes >= 1024 * 1024 ? `${Math.round(maxBytes / 1024 / 1024)} MB` : `${maxBytes} bytes`;
    return fail('too-large', `The file is larger than the ${limit} import limit.`);
  }
  const source = stripBom(text);
  if (/<!DOCTYPE/i.test(source) || /<!ENTITY/i.test(source)) {
    return fail('doctype-forbidden', `The file contains a DOCTYPE or entity declaration. EnterArch refuses these for security (entity expansion, external resources); ${opts.kind} never need them.`);
  }
  if (source.trim() === '') return fail('not-xml', 'The file is empty.');
  let parser = opts.domParser;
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
  return { ok: true, root };
}
