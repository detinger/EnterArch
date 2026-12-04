import type { ExchangeSchemaPin } from './types.ts';

/**
 * Pinned Open Group Model Exchange File Format 3.1 schema files (PLAN.md 2.2: pin each XML
 * adapter to a verified schema). The XSDs carry no redistribution grant, so they are NOT
 * committed: `npm run fetch:xsd` downloads them into conformance/cache/xsd/3.1/ (gitignored)
 * and refuses any file whose SHA-256 differs from the pin below.
 *
 * This module has no runtime imports so the fetch script can load it with
 * `node --experimental-strip-types`.
 */
export const EXCHANGE_SCHEMA_31: ExchangeSchemaPin = {
  id: 'archimate-exchange-3.1',
  title: 'The Open Group ArchiMate Model Exchange File Format 3.1',
  namespace: 'http://www.opengroup.org/xsd/archimate/3.0/',
  status: 'provisional',
  files: [
    {
      name: 'archimate3_Model.xsd',
      url: 'https://www.opengroup.org/xsd/archimate/3.1/archimate3_Model.xsd',
      sha256: 'dd451abe3e3193f91dd9544b279af9bbbf17e75ff1ef86f65ad52b3f8cd29794',
    },
    {
      name: 'archimate3_View.xsd',
      url: 'https://www.opengroup.org/xsd/archimate/3.1/archimate3_View.xsd',
      sha256: 'd708ce176403034b1229b892712cfd69660aefe17da4cc54acea1ac35e4a9854',
    },
    {
      name: 'archimate3_Diagram.xsd',
      url: 'https://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd',
      sha256: '6419080f4c4bc43b4a7b8acf870146a7bae6c3487a3ce08d3c521c028ea6056e',
    },
    {
      name: 'xml.xsd',
      url: 'https://www.w3.org/2001/xml.xsd',
      sha256: '61960fb3131e38022caad5360e2f33a3382578ab3c80cd58bd74320ede61b20c',
    },
  ],
  note:
    'Pinned to the Open Group 3.1 XSDs (namespace http://www.opengroup.org/xsd/archimate/3.0/, revision dates 15 July / 8 September 2019, status "Preliminary"); archimate3_Diagram.xsd is the entry schema. Files are fetched locally for validation only and never redistributed; their terms are unverified. Tested with original synthetic fixtures only, not with tool-exported files. XML export is limited to ArchiMate 3.x staging models; no ArchiMate 4 exchange schema has been verified.',
};

/** Schema file used as the validation entry point (it includes View and Model). */
export const EXCHANGE_SCHEMA_31_ENTRY = 'archimate3_Diagram.xsd';

/** Location hint written into exported files (xsi:schemaLocation). */
export const EXCHANGE_SCHEMA_31_LOCATION = 'http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd';
