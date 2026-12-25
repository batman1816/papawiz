// Smoke test: every public page at laptop and phone size.
//   node tests/smoke.mjs [base-url] [signed-in-state.json]
// Fails on console errors (CSP violations included), broken internal links, sideways scroll,
// a missing h1 or title, or a status other than 200. Needs Playwright (project or global install).
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

function playwright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch {
    return createRequire(`${execSync("npm root -g").toString().trim()}/`)("playwright");
  }
}

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const statePath = process.argv[3];
const SIZES = { laptop: { width: 1366, height: 768 }, phone: { width: 390, height: 844 } };
const PUBLIC = ["/", "/past-papers", "/ai", "/pricing", "/signup", "/login", "/forgot-password", "/contact", "/terms", "/privacy", "/refunds", "/copyright"];
const SIGNED_IN = ["/account", "/account/settings", "/papers", "/generate"];
const failures = new Set();
const links = new Map(); // link -> a page it was found on
const started = Date.now();

/** The saved cookies, moved to the host under test (they are saved for the live site). */
function loadState() {
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  const { hostname, protocol } = new URL(base);
  for (const c of state.cookies) Object.assign(c, { domain: hostname, secure: protocol === "https:", sameSite: "Lax" });
  return state;
}

async function visit(context, size, path) {
  const where = `${size} ${path}`;
  const page = await context.newPage();
  page.on("pageerror", (e) => failures.add(`${where}: script error: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => {
    if (m.type() === "error") failures.add(`${where}: console: ${m.text().slice(0, 200)} ${m.location().url ?? ""}`);
  });
  try {
    const res = await page.goto(base + path, { waitUntil: "load", timeout: 20_000 });
    await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => {});
    if (res?.status() !== 200) failures.add(`${where}: status ${res?.status()}`);
    const seen = await page.evaluate(() => ({
      title: document.title.trim(),
      h1: [...document.querySelectorAll("h1")].some((h) => h.textContent.trim()),
      wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      links: [...document.querySelectorAll("a[href]")].filter((a) => a.origin === location.origin).map((a) => a.pathname + a.search),
    }));
    if (!seen.title) failures.add(`${where}: no title`);
    if (!seen.h1) failures.add(`${where}: no h1`);
    if (seen.wide > 1) failures.add(`${where}: scrolls sideways by ${seen.wide}px`);
    for (const l of seen.links) if (!links.has(l)) links.set(l, path);
  } catch (e) {
    failures.add(`${where}: ${e.message.split("\n")[0]}`);
  } finally {
    await page.close();
  }
}

/** Runs `job` over `items`, a few at a time. */
async function pool(items, n, job) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await job(queue.shift()); }));
}

const browser = await playwright().chromium.launch();
try {
  const anon = await browser.newContext();
  const map = await anon.request.get(`${base}/sitemap.xml`).then((r) => (r.ok() ? r.text() : ""));
  const listed = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  if (!listed.length) failures.add("/sitemap.xml: empty or missing");
  // every listed page, but only two of the many subject pages
  const subjects = listed.filter((p) => /^\/past-papers\/./.test(p)).slice(0, 2);
  const paths = [...new Set([...PUBLIC, ...listed.filter((p) => !/^\/past-papers\/./.test(p)), ...subjects])];

  const runs = [];
  for (const [size, viewport] of Object.entries(SIZES)) {
    const options = { viewport, ...(size === "phone" ? { isMobile: true, hasTouch: true } : {}) };
    const out = await browser.newContext(options);
    for (const p of paths) runs.push([out, size, p]);
    if (statePath) {
      const signedIn = await browser.newContext({ ...options, storageState: loadState() });
      for (const p of SIGNED_IN) runs.push([signedIn, `${size} signed-in`, p]);
    }
  }
  await pool(runs, 4, (r) => visit(...r));

  const missing = await anon.request.get(`${base}/no-such-page-here`);
  if (missing.status() !== 404) failures.add(`/no-such-page-here: status ${missing.status()}, expected 404`);

  // signed-out requests: a redirect to sign-in is fine, a dead end is not
  const check = [...links.keys()].filter((l) => !/\/(pdf|signout)(\?|$)/.test(l)).slice(0, 80);
  await pool(check, 6, async (l) => {
    const r = await anon.request.get(base + l, { timeout: 20_000 }).catch((e) => ({ status: () => e.message.split("\n")[0] }));
    if (r.status() !== 200) failures.add(`broken link ${l} (on ${links.get(l)}): ${r.status()}`);
  });

  console.log(`${runs.length} page views, ${check.length} links, ${Math.round((Date.now() - started) / 1000)} s`);
} finally {
  await browser.close();
}
if (failures.size) {
  console.error(`FAIL (${failures.size})\n- ${[...failures].join("\n- ")}`);
  process.exitCode = 1;
} else console.log("PASS");
