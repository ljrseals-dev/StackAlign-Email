#!/usr/bin/env node
// Bundle budget gate. Reads dist/.vite/manifest.json (build.manifest: true) and measures GZIP sizes.
//   Initial JS (index.html static closure)            <= 150 KB   [enforced]
//   Initial CSS                                        <=  40 KB   [enforced]
//   Marketing Studio lazy chunk closure (per view)     <= 200 KB   [enforced]
//   Workspace initial vs Mail-only initial (mail.html) <=   8 KB growth [enforced: "mail client unchanged"]
//   Marketing code must not appear in the initial set  [enforced]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const dist = process.argv[2] ?? "dist";
const KB = 1024;
const LIMITS = { initialJs: 150 * KB, initialCss: 40 * KB, lazyView: 200 * KB, mailGrowth: 8 * KB };
const manifestPath = join(dist, ".vite", "manifest.json");
if (!existsSync(manifestPath)) { console.error(`Missing ${manifestPath}. Run \`pnpm build\` first (build.manifest must be true).`); process.exit(2); }
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const gz = (file) => gzipSync(readFileSync(join(dist, file)), { level: 9 }).length;

function closure(key, seen = new Set()) {
  const entry = manifest[key]; if (!entry || seen.has(key)) return seen;
  seen.add(key);
  for (const dep of entry.imports ?? []) closure(dep, seen);
  return seen;
}
function measure(keys) {
  const js = new Set(), css = new Set();
  for (const k of keys) { const e = manifest[k]; if (e.file.endsWith(".js")) js.add(e.file); for (const c of e.css ?? []) css.add(c); }
  const rows = [...js].map((f) => ({ file: f, kind: "js", gzip: gz(f) })).concat([...css].map((f) => ({ file: f, kind: "css", gzip: gz(f) })));
  return { rows, js: rows.filter((r) => r.kind === "js").reduce((n, r) => n + r.gzip, 0), css: rows.filter((r) => r.kind === "css").reduce((n, r) => n + r.gzip, 0) };
}
const entryKey = (html) => Object.keys(manifest).find((k) => manifest[k].isEntry && k === html);

const workspaceKey = entryKey("index.html"), mailKey = entryKey("mail.html");
if (!workspaceKey || !mailKey) { console.error("index.html / mail.html entries not found in manifest"); process.exit(2); }
const workspaceKeys = closure(workspaceKey);
const initial = measure(workspaceKeys);
const mailOnly = measure(closure(mailKey));

const lazyViews = [];
for (const k of workspaceKeys) for (const d of manifest[k].dynamicImports ?? []) {
  const keys = new Set([...closure(d)].filter((x) => !workspaceKeys.has(x)));
  const m = measure(keys);
  lazyViews.push({ view: manifest[d].src ?? d, gzip: m.js + m.css, files: m.rows.length });
}
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };
check(initial.js <= LIMITS.initialJs, `Initial JS ${(initial.js / KB).toFixed(1)} KB gzip exceeds ${LIMITS.initialJs / KB} KB`);
check(initial.css <= LIMITS.initialCss, `Initial CSS ${(initial.css / KB).toFixed(1)} KB gzip exceeds ${LIMITS.initialCss / KB} KB`);
for (const v of lazyViews) check(v.gzip <= LIMITS.lazyView, `Lazy chunk ${v.view} is ${(v.gzip / KB).toFixed(1)} KB gzip (limit ${LIMITS.lazyView / KB} KB)`);
const growth = initial.js + initial.css - (mailOnly.js + mailOnly.css);
check(growth <= LIMITS.mailGrowth, `Workspace shell grows the mail-only initial bundle by ${(growth / KB).toFixed(1)} KB gzip (limit ${LIMITS.mailGrowth / KB} KB)`);
const leaked = initial.rows.filter((r) => /(campaign-engine|funnel|automation|analytics|integrations|page-editor|marketing-send-bridge|audience)/i.test(r.file));
for (const r of leaked) failures.push(`Marketing code in the initial bundle: ${r.file}`);
const viewNames = lazyViews.filter((v) => /views\//.test(v.view)).length;
check(viewNames >= 5, `Expected 5 lazy Marketing Studio views, found ${viewNames}`);

const report = { generatedAt: new Date(0).toISOString(), limitsBytes: LIMITS, initial: { jsGzip: initial.js, cssGzip: initial.css, files: initial.rows }, mailOnlyInitial: { jsGzip: mailOnly.js, cssGzip: mailOnly.css }, shellGrowthGzip: growth, lazyViews, failures };
writeFileSync(join(dist, "budget-report.json"), JSON.stringify(report, null, 2));
const row = (n, v, l) => `${n.padEnd(34)} ${(v / KB).toFixed(1).padStart(7)} KB / ${(l / KB).toFixed(0)} KB`;
console.log(row("Initial JS (gzip)", initial.js, LIMITS.initialJs));
console.log(row("Initial CSS (gzip)", initial.css, LIMITS.initialCss));
console.log(`${"Mail-only initial (gzip)".padEnd(34)} ${((mailOnly.js + mailOnly.css) / KB).toFixed(1).padStart(7)} KB   (shell growth ${(growth / KB).toFixed(1)} KB)`);
for (const v of lazyViews) console.log(row(`lazy ${v.view}`, v.gzip, LIMITS.lazyView));
if (failures.length) { console.error("\nBUDGET FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
console.log("\nBudget OK. Report: " + join(dist, "budget-report.json"));
