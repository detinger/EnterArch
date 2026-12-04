export * from './types.ts';

/**
 * Interchange package (PLAN.md 2.2): Open Group Model Exchange File Format 3.1 parse and
 * serialize with a loss report (exchange.ts), and ArchiMate 3.x → 4 migration planning and
 * application (migrate.ts), and export of ArchiMate 4 projects as 3.2 content for tools such as
 * Archi (export3.ts). Archi's own .archimate files (plain or zip archive) are read into the same
 * staging model as exchange files (archi.ts). The schema pin lives in schema-pin.ts.
 */
export { EXCHANGE_SCHEMA_31 } from './schema-pin.ts';
export { isExchangeXml, parseExchangeXml, serializeExchangeXml } from './exchange.ts';
export { planMigration, applyMigration } from './migrate.ts';
export { ARCHI_IMPORT_NOTE, exportArchimate3, SPECIALIZATION_PROPERTY_ID, type Archimate3Export, type Archimate3TypeMapping } from './export3.ts';
export { ARCHI_MODEL_VERSION, ARCHI_NAMESPACE, serializeArchiModel } from './archi-write.ts';
export { ARCHI_FORMAT_NAME, isArchiModel, isZipArchive, parseArchiFile, parseArchiModel, readArchiArchive, type ArchiArchiveInfo, type ArchiParseOptions } from './archi.ts';
