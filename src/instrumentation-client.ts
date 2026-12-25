/*
 * Runs in the browser before any app code. Zod otherwise tries `new Function` to speed itself up, which the
 * Content-Security-Policy refuses (and reports on every page that checks a form).
 */
const g = globalThis as { __zod_globalConfig?: { jitless?: boolean } };
(g.__zod_globalConfig ??= {}).jitless = true;
