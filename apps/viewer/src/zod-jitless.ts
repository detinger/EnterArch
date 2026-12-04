/**
 * Must stay the FIRST import of main.tsx.
 *
 * The published file runs under a CSP without 'unsafe-eval'. Zod 4 probes `new Function`
 * when an object schema is created unless `jitless` is already set, and Chromium reports
 * that probe as a CSP violation even though Zod catches it. Zod keeps its configuration on
 * `globalThis.__zod_globalConfig` (shared across copies), so setting it here, before the
 * modules that define schemas evaluate, avoids the probe. Validation behaviour is unchanged.
 */
const host = globalThis as { __zod_globalConfig?: Record<string, unknown> };
host.__zod_globalConfig = { ...(host.__zod_globalConfig ?? {}), jitless: true };

export {};
