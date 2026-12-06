import type { ThemePreference } from '@hexarch/ui';

/**
 * Guarded localStorage. Opened from file://, storage may be unavailable or throw
 * (privacy modes, per-file origins); the viewer then simply does not persist.
 */
const KEY = 'hexarch.viewer.theme';
/** Written by viewers published under the product's former name (EnterArch). */
const LEGACY_KEY = 'enterarch.viewer.theme';

export function loadThemePreference(): ThemePreference {
  try {
    const storage = globalThis.localStorage;
    const value = storage?.getItem(KEY) ?? storage?.getItem(LEGACY_KEY);
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    globalThis.localStorage?.setItem(KEY, pref);
  } catch {
    /* not persisted */
  }
}
