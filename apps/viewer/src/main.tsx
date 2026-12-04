// Keep first: configures Zod before any schema module evaluates (strict CSP, no eval).
import './zod-jitless.ts';
import '@enterarch/ui/styles.css';
import './viewer.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyTheme } from '@enterarch/ui';
import { BundleReadError, readBundleFromDocument, readNoticesFromDocument, type PublishBundle } from '@enterarch/publisher/read';
import { App, LoadError } from './App.tsx';
import { demoBundle } from './demo.ts';
import { loadThemePreference } from './storage.ts';

function load(): { bundle: PublishBundle } | { error: string } {
  try {
    return { bundle: readBundleFromDocument(document) };
  } catch (err) {
    // Development only: the unpublished template gets a small in-code demo model.
    if (import.meta.env.DEV && err instanceof BundleReadError && err.placeholder) return { bundle: demoBundle() };
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

const themePreference = loadThemePreference();
applyTheme(themePreference);
const loaded = load();
const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      {'bundle' in loaded ? <App bundle={loaded.bundle} notices={readNoticesFromDocument(document)} initialTheme={themePreference} /> : <LoadError message={loaded.error} />}
    </StrictMode>,
  );
}
