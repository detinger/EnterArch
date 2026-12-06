// Keep first in main.tsx: moves settings saved under the product's former name before any
// module reads them (the store reads the theme when it is created).
import { migrateLegacySettings } from '@hexarch/repository';

let storage: Storage | undefined;
try {
  storage = globalThis.localStorage;
} catch {
  storage = undefined;
}
migrateLegacySettings(storage);
