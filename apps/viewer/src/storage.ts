import type { ThemePreference } from '@enterarch/ui';

/**
 * Guarded localStorage. Opened from file://, storage may be unavailable or throw
 * (privacy modes, per-file origins); the viewer then simply does not persist.
 */
const KEY = 'enterarch.viewer.theme';

export function loadThemePreference(): ThemePreference {
  try {
    const value = globalThis.localStorage?.getItem(KEY);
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
