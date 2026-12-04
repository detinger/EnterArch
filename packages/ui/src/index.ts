/** Theme preference handling shared by studio and viewer (STYLE.md 15). */
export type ThemePreference = 'system' | 'light' | 'dark';

export function resolveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref !== 'system') return pref;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(pref: ThemePreference): 'light' | 'dark' {
  const theme = resolveTheme(pref);
  document.documentElement.dataset.theme = theme;
  return theme;
}
