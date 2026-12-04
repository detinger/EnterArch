import { SPECIALIZATION_PROPERTY_ID } from './export3.ts';
import type { ExchangeConnection, ExchangeElement, ExchangeModel, ExchangeNode, ExchangeProperty, LangString } from './types.ts';
import { escapeAttr, escapeText } from './xml.ts';

/**
 * Archi's own model format (.archimate), written from the ArchiMate 3.2 exchange model that
 * exportArchimate3 builds. Archi opens it with File → Open… or a double-click, without the
 * exchange importer.
 *
 * The format is Archi's EMF serialization, not a published standard. Names and values follow
 * Archi 5.12 (model version 5.0.0):
 * - top-level folders by type (strategy … diagrams)
 * - access types write 0, read 1, access 2, read/write 3
 * - junction type "" for and, "or" for or
 * - profiles as `<profile name conceptType>` referenced from `profiles`
 * - diagram objects, groups and notes with bounds relative to their parent
 * - only relationship connections between two written element objects
 * - bendpoints as offsets from the centres of the source and target shapes
 */

export const ARCHI_NAMESPACE = 'http://www.archimatetool.com/archimate';
/** Model version written by Archi 5.x; Archi 4 refuses files from a newer version. */
export const ARCHI_MODEL_VERSION = '5.0.0';

type FolderType = 'strategy' | 'business' | 'application' | 'technology' | 'motivation' | 'implementation_migration' | 'other' | 'relations' | 'diagrams';

const FOLDERS: { type: FolderType; name: string }[] = [
  { type: 'strategy', name: 'Strategy' },
  { type: 'business', name: 'Business' },
  { type: 'application', name: 'Application' },
  { type: 'technology', name: 'Technology & Physical' },
  { type: 'motivation', name: 'Motivation' },
  { type: 'implementation_migration', name: 'Implementation & Migration' },
  { type: 'other', name: 'Other' },
  { type: 'relations', name: 'Relations' },
  { type: 'diagrams', name: 'Views' },
];

const FOLDER_OF: Record<string, FolderType> = {};
const add = (folder: FolderType, types: string[]) => types.forEach((t) => (FOLDER_OF[t] = folder));
add('strategy', ['Resource', 'Capability', 'CourseOfAction', 'ValueStream']);
add('business', ['BusinessActor', 'BusinessRole', 'BusinessCollaboration', 'BusinessInterface', 'BusinessProcess', 'BusinessFunction', 'BusinessInteraction', 'BusinessEvent', 'BusinessService', 'BusinessObject', 'Contract', 'Representation', 'Product']);
add('application', ['ApplicationComponent', 'ApplicationCollaboration', 'ApplicationInterface', 'ApplicationFunction', 'ApplicationInteraction', 'ApplicationProcess', 'ApplicationEvent', 'ApplicationService', 'DataObject']);
add('technology', ['Node', 'Device', 'SystemSoftware', 'TechnologyCollaboration', 'TechnologyInterface', 'Path', 'CommunicationNetwork', 'TechnologyFunction', 'TechnologyProcess', 'TechnologyInteraction', 'TechnologyEvent', 'TechnologyService', 'Artifact', 'Equipment', 'Facility', 'DistributionNetwork', 'Material']);
add('motivation', ['Stakeholder', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement', 'Constraint', 'Meaning', 'Value']);
add('implementation_migration', ['WorkPackage', 'Deliverable', 'ImplementationEvent', 'Plateau', 'Gap']);
add('other', ['Grouping', 'Location', 'AndJunction', 'OrJunction']);

const ACCESS_TYPE: Record<string, number> = { Write: 0, Read: 1, Access: 2, ReadWrite: 3 };

/** Archi class name for an exchange element type (junctions are one class with a type). */
function archiClass(exchangeType: string): string {
  return exchangeType === 'AndJunction' || exchangeType === 'OrJunction' ? 'Junction' : exchangeType;
}

const first = (list: LangString[]): string | undefined => list[0]?.value;
const attr = (name: string, value: string | number | undefined) => (value === undefined ? '' : ` ${name}="${escapeAttr(String(value))}"`);

/** Fresh ids for folders and profiles that cannot collide with the model's own ids. */
function idMaker(model: ExchangeModel) {
  const used = new Set<string>([model.identifier]);
  const visit = (nodes: ExchangeNode[]) => nodes.forEach((n) => (used.add(n.identifier), visit(n.nodes)));
  for (const e of model.elements) used.add(e.identifier);
  for (const r of model.relationships) used.add(r.identifier);
  for (const v of model.views) {
    used.add(v.identifier);
    visit(v.nodes);
    for (const c of v.connections) used.add(c.identifier);
  }
  return (base: string) => {
    let id = base;
    for (let i = 2; used.has(id); i += 1) id = `${base}-${i}`;
    used.add(id);
    return id;
  };
}

export function serializeArchiModel(model: ExchangeModel): string {
  const newId = idMaker(model);
  const defNames = new Map(model.propertyDefinitions.map((d) => [d.identifier, first(d.names) ?? d.identifier]));
  const out: string[] = [];
  const line = (depth: number, text: string) => out.push(`${'  '.repeat(depth)}${text}`);

  const properties = (depth: number, list: ExchangeProperty[]) => {
    for (const p of list) {
      if (p.definitionRef === SPECIALIZATION_PROPERTY_ID) continue;
      line(depth, `<property${attr('key', defNames.get(p.definitionRef) ?? p.definitionRef)}${attr('value', first(p.values) ?? '')}/>`);
    }
  };
  const documentation = (depth: number, tag: string, list: LangString[]) => {
    const text = first(list);
    if (text) line(depth, `<${tag}>${escapeText(text)}</${tag}>`);
  };

  // Specializations become Archi profiles, one per name and concept type.
  const profiles = new Map<string, { id: string; name: string; conceptType: string }>();
  const profileOf = (e: ExchangeElement): string | undefined => {
    const name = first(e.properties.find((p) => p.definitionRef === SPECIALIZATION_PROPERTY_ID)?.values ?? []);
    if (!name) return undefined;
    const conceptType = archiClass(e.type);
    const key = `${conceptType}\u0000${name}`;
    if (!profiles.has(key)) profiles.set(key, { id: newId(`id-profile-${profiles.size + 1}`), name, conceptType });
    return profiles.get(key)!.id;
  };

  const element = (depth: number, e: ExchangeElement) => {
    const cls = archiClass(e.type);
    const profile = profileOf(e);
    const open = `<element xsi:type="archimate:${cls}"${attr('name', first(e.names))}${attr('id', e.identifier)}${e.type === 'OrJunction' ? ' type="or"' : ''}${attr('profiles', profile)}`;
    const hasBody = Boolean(first(e.documentation)) || e.properties.some((p) => p.definitionRef !== SPECIALIZATION_PROPERTY_ID);
    if (!hasBody) return line(depth, `${open}/>`);
    line(depth, `${open}>`);
    documentation(depth + 1, 'documentation', e.documentation);
    properties(depth + 1, e.properties);
    line(depth, '</element>');
  };

  line(0, '<?xml version="1.0" encoding="UTF-8"?>');
  line(0, `<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="${ARCHI_NAMESPACE}"${attr('name', first(model.names) ?? 'Model')}${attr('id', model.identifier)} version="${ARCHI_MODEL_VERSION}">`);

  for (const folder of FOLDERS) {
    const id = newId(`id-folder-${folder.type}`);
    const open = `<folder${attr('name', folder.name)}${attr('id', id)} type="${folder.type}"`;
    const lines: (() => void)[] = [];
    if (folder.type === 'relations') {
      for (const r of model.relationships) {
        lines.push(() => {
          let extra = '';
          if (r.type === 'Access') extra += attr('accessType', ACCESS_TYPE[r.accessType ?? 'Access'] ?? 2);
          if (r.type === 'Influence' && r.modifier) extra += attr('strength', r.modifier);
          if (r.type === 'Association' && r.isDirected) extra += ' directed="true"';
          const open = `<element xsi:type="archimate:${r.type}Relationship"${attr('name', first(r.names))}${attr('id', r.identifier)}${attr('source', r.source)}${attr('target', r.target)}${extra}`;
          if (!first(r.documentation) && !r.properties.length) return line(2, `${open}/>`);
          line(2, `${open}>`);
          documentation(3, 'documentation', r.documentation);
          properties(3, r.properties);
          line(2, '</element>');
        });
      }
    } else if (folder.type === 'diagrams') {
      for (const v of model.views) lines.push(() => view(v));
    } else {
      for (const e of model.elements) if ((FOLDER_OF[e.type] ?? 'other') === folder.type) lines.push(() => element(2, e));
    }
    if (!lines.length) {
      line(1, `${open}/>`);
      continue;
    }
    line(1, `${open}>`);
    lines.forEach((write) => write());
    line(1, '</folder>');
  }

  documentation(1, 'purpose', model.documentation);
  properties(1, model.properties);
  for (const p of profiles.values()) line(1, `<profile${attr('name', p.name)}${attr('id', p.id)}${attr('conceptType', p.conceptType)}/>`);
  line(0, '</archimate:model>');
  return `${out.join('\n')}\n`;

  function view(v: ExchangeModel['views'][number]) {
    // Shapes Archi can hold: element objects, groups (exchange containers) and notes (labels).
    const writable = (n: ExchangeNode) => (n.type === 'Element' && Boolean(n.elementRef)) || n.type === 'Container' || n.type === 'Label';
    // Absolute bounds of every shape that is written; a shape's children go only if it does.
    const abs = new Map<string, { x: number; y: number; w: number; h: number; element: boolean }>();
    const collect = (nodes: ExchangeNode[]) => {
      for (const n of nodes) {
        if (!writable(n)) continue;
        abs.set(n.identifier, { x: n.x, y: n.y, w: n.w, h: n.h, element: n.type === 'Element' });
        collect(n.nodes);
      }
    };
    collect(v.nodes);
    // Only relationship connections between two written element objects.
    const outgoing = new Map<string, ExchangeConnection[]>();
    const incoming = new Map<string, string[]>();
    for (const c of v.connections) {
      if (c.type !== 'Relationship' || !c.relationshipRef || !abs.get(c.source)?.element || !abs.get(c.target)?.element) continue;
      outgoing.set(c.source, [...(outgoing.get(c.source) ?? []), c]);
      incoming.set(c.target, [...(incoming.get(c.target) ?? []), c.identifier]);
    }
    const centre = (id: string) => {
      const b = abs.get(id)!;
      return { x: b.x + Math.trunc(b.w / 2), y: b.y + Math.trunc(b.h / 2) };
    };
    const bounds = (depth: number, n: ExchangeNode, parent: { x: number; y: number }) =>
      line(depth, `<bounds x="${Math.round(n.x - parent.x)}" y="${Math.round(n.y - parent.y)}" width="${Math.round(n.w)}" height="${Math.round(n.h)}"/>`);

    const node = (depth: number, n: ExchangeNode, parent: { x: number; y: number }) => {
      if (!writable(n)) return;
      if (n.type === 'Label') {
        line(depth, `<child xsi:type="archimate:Note"${attr('id', n.identifier)}>`);
        bounds(depth + 1, n, parent);
        const text = first(n.labels);
        if (text) line(depth + 1, `<content>${escapeText(text)}</content>`);
        line(depth, '</child>');
        return;
      }
      if (n.type === 'Container') {
        line(depth, `<child xsi:type="archimate:Group"${attr('id', n.identifier)}${attr('name', first(n.labels) ?? '')}>`);
        bounds(depth + 1, n, parent);
        for (const child of n.nodes) node(depth + 1, child, n);
        line(depth, '</child>');
        return;
      }
      const targets = incoming.get(n.identifier);
      line(depth, `<child xsi:type="archimate:DiagramObject"${attr('id', n.identifier)}${attr('targetConnections', targets?.join(' '))}${attr('archimateElement', n.elementRef)}>`);
      bounds(depth + 1, n, parent);
      for (const c of outgoing.get(n.identifier) ?? []) {
        const open = `<sourceConnection xsi:type="archimate:Connection"${attr('id', c.identifier)}${attr('source', c.source)}${attr('target', c.target)}${attr('archimateRelationship', c.relationshipRef)}`;
        if (!c.bendpoints.length) {
          line(depth + 1, `${open}/>`);
          continue;
        }
        line(depth + 1, `${open}>`);
        const s = centre(c.source);
        const t = centre(c.target);
        for (const b of c.bendpoints) {
          const x = Math.round(b.x);
          const y = Math.round(b.y);
          line(depth + 2, `<bendpoint startX="${x - s.x}" startY="${y - s.y}" endX="${x - t.x}" endY="${y - t.y}"/>`);
        }
        line(depth + 1, '</sourceConnection>');
      }
      for (const child of n.nodes) node(depth + 1, child, n);
      line(depth, '</child>');
    };

    line(2, `<element xsi:type="archimate:ArchimateDiagramModel"${attr('name', first(v.names) ?? 'View')}${attr('id', v.identifier)}>`);
    documentation(3, 'documentation', v.documentation);
    properties(3, v.properties);
    for (const n of v.nodes) node(3, n, { x: 0, y: 0 });
    line(2, '</element>');
  }
}
