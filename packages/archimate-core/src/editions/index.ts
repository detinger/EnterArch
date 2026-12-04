import type { EditionDef, EditionId, ElementTypeDef, RelationshipTypeDef } from '../edition.ts';
import { ARCHIMATE_4 } from './archimate4.ts';

export { ARCHIMATE_4, ARCHIMATE_4_ELEMENTS, ARCHIMATE_4_RELATIONSHIPS } from './archimate4.ts';
export { ARCHIMATE_32_TYPES, MAPPING_32_TO_4, legacy32NamesFor, legacy32TypeFor, type Legacy32Mapping, type Legacy32MappingKind } from './archimate32.ts';
export * from './sources.ts';

/** Junction pseudo-type id; junctions are relationship connectors, not elements. */
export const JUNCTION_TYPE = 'junction';

const EDITIONS: Partial<Record<EditionId, EditionDef>> = {
  'archimate-4': ARCHIMATE_4,
};

export function getEdition(id: EditionId): EditionDef {
  const edition = EDITIONS[id];
  if (!edition) {
    throw new Error(`Edition ${id} is not supported for authoring in this build.`);
  }
  return edition;
}

export function isEditionSupported(id: string): id is EditionId {
  return Object.hasOwn(EDITIONS, id);
}

const elementIndex = new Map<string, Map<string, ElementTypeDef>>();

export function elementType(edition: EditionId, typeId: string): ElementTypeDef | undefined {
  let index = elementIndex.get(edition);
  if (!index) {
    index = new Map(getEdition(edition).elementTypes.map((t) => [t.id, t]));
    elementIndex.set(edition, index);
  }
  return index.get(typeId);
}

export function relationshipType(edition: EditionId, typeId: string): RelationshipTypeDef | undefined {
  return getEdition(edition).relationshipTypes.find((r) => r.id === typeId);
}

export function typeLabel(edition: EditionId, typeId: string): string {
  if (typeId === JUNCTION_TYPE) return 'Junction';
  return elementType(edition, typeId)?.name ?? relationshipType(edition, typeId)?.name ?? `Unknown type “${typeId}”`;
}
