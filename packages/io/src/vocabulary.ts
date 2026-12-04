/**
 * xsi:type vocabularies of the exchange format 3.1, as enumerated in archimate3_Model.xsd
 * (ElementTypeEnum, RelationshipTypeEnum) and archimate3_Diagram.xsd (node, connection and
 * view types). Type names only.
 */

export const EXCHANGE_ELEMENT_TYPES = [
  'BusinessActor', 'BusinessRole', 'BusinessCollaboration', 'BusinessInterface', 'BusinessProcess', 'BusinessFunction',
  'BusinessInteraction', 'BusinessEvent', 'BusinessService', 'BusinessObject', 'Contract', 'Representation', 'Product',
  'ApplicationComponent', 'ApplicationCollaboration', 'ApplicationInterface', 'ApplicationFunction', 'ApplicationInteraction',
  'ApplicationProcess', 'ApplicationEvent', 'ApplicationService', 'DataObject',
  'Node', 'Device', 'SystemSoftware', 'TechnologyCollaboration', 'TechnologyInterface', 'Path', 'CommunicationNetwork',
  'TechnologyFunction', 'TechnologyProcess', 'TechnologyInteraction', 'TechnologyEvent', 'TechnologyService', 'Artifact',
  'Equipment', 'Facility', 'DistributionNetwork', 'Material',
  'Stakeholder', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement', 'Constraint', 'Meaning', 'Value',
  'Resource', 'Capability', 'CourseOfAction', 'ValueStream',
  'WorkPackage', 'Deliverable', 'ImplementationEvent', 'Plateau', 'Gap',
  'Grouping', 'Location',
  'AndJunction', 'OrJunction',
] as const;

/** Element types whose XSD type does not require a name (composites and junctions). */
export const EXCHANGE_UNNAMED_ELEMENT_TYPES: readonly string[] = ['Grouping', 'Location', 'AndJunction', 'OrJunction'];

export const EXCHANGE_RELATIONSHIP_TYPES = [
  'Composition', 'Aggregation', 'Assignment', 'Realization', 'Serving', 'Access', 'Influence', 'Triggering', 'Flow',
  'Specialization', 'Association',
] as const;

export const EXCHANGE_ACCESS_TYPES = ['Access', 'Read', 'Write', 'ReadWrite'] as const;

export const EXCHANGE_PROPERTY_TYPES = ['string', 'boolean', 'currency', 'date', 'time', 'number'] as const;

export const EXCHANGE_NODE_TYPES: readonly string[] = ['Element', 'Label', 'Container'];
/** Node types that may contain nested nodes. */
export const EXCHANGE_CONTAINER_NODE_TYPES: readonly string[] = ['Element', 'Container'];
export const EXCHANGE_CONNECTION_TYPES: readonly string[] = ['Relationship', 'NestingRelationship', 'Line'];
/** Connection types that must reference a relationship. */
export const EXCHANGE_RELATIONSHIP_CONNECTION_TYPES: readonly string[] = ['Relationship', 'NestingRelationship'];
export const EXCHANGE_VIEW_TYPES: readonly string[] = ['Diagram'];

const ELEMENT_SET = new Set<string>(EXCHANGE_ELEMENT_TYPES);
const RELATIONSHIP_SET = new Set<string>(EXCHANGE_RELATIONSHIP_TYPES);

export const isExchangeElementType = (t: string): boolean => ELEMENT_SET.has(t);
export const isExchangeRelationshipType = (t: string): boolean => RELATIONSHIP_SET.has(t);

/** "BusinessActor" → "business-actor"; "CourseOfAction" → "course-of-action". */
export function pascalToKebab(t: string): string {
  return t.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

/** "business-actor" → "BusinessActor". */
export function kebabToPascal(id: string): string {
  return id
    .split('-')
    .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p))
    .join('');
}
