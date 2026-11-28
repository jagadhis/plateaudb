// Runs Dexie's own unit tests (the pinned Dexie version, see prepare.ts) in Chromium, WebKit and
// Firefox (headless, Playwright, persistent profiles so storage is on disk) with Dexie on the
// browser's IndexedDB (`native`), on plateau's engine (`plateau`) and on plateau forced onto the
// browser's IndexedDB (`fallback`), prints the counts and every test whose outcome differs from
// native.
//
//   bun dexie/run.ts [--browsers chromium,webkit,firefox] [--impls native,plateau,fallback]
//                    [--filter text] [--json out.json] [--verbose]
// Exits non-zero if a test that passes natively fails on plateau or the fallback, other than the
// known differences listed below with their reason, or if a page ran on the wrong backend.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { launchOptions, types } from "../conformance/browsers";
import { DEXIE_VERSION, prepare } from "./prepare";

const argv = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const browsers = arg("browsers", "chromium,webkit,firefox").split(",").filter(Boolean);
const impls = arg("impls", "native,plateau,fallback").split(",").filter(Boolean);
const jsonOut = arg("json", "");
const filter = arg("filter", "");
const verbose = argv.includes("--verbose");

/** Dexie tests that pass natively and fail on plateau's engine, with the reason. They still run and
 * every run prints them. Keyed `module: name`. */
const KNOWN: Record<string, string> = {
  "table: Issue #1280 - add() with auto-incrementing ID and CryptoKey":
    "plateau writes values to its own files, and a CryptoKey cannot leave the browser's key store (a non-extractable key has no bytes to write), so it throws DataCloneError; native IndexedDB keeps the key object",
};

interface Test {
  module: string;
  name: string;
  passed: number;
  failed: number;
  total: number;
  ms: number;
  messages: string[];
}

await prepare();
const server = await createServer({ configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)), server: { port: 0, host: "127.0.0.1" } });
await server.listen();
const url = server.resolvedUrls!.local[0];

async function runPage(b: string, impl: string) {
  const profile = await mkdtemp(join(tmpdir(), "plateau-dexie-"));
  const ctx = await types[b].launchPersistentContext(profile, { ...(await launchOptions(b)), headless: true });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const t0 = Date.now();
  await page.goto(`${url}?impl=${impl}${filter ? `&filter=${encodeURIComponent(filter)}` : ""}`);
  await page.waitForFunction(() => window.dexie?.done === true, null, { timeout: 30 * 60_000, polling: 1000 });
  const out = (await page.evaluate(() => window.dexie)) as { backend: string; version: string; tests: Test[] };
  await ctx.close();
  await rm(profile, { recursive: true, force: true });
  if (errors.length && verbose) console.log(`    console errors:\n      ${errors.slice(0, 40).join("\n      ")}`);
  return { ...out, seconds: Math.round((Date.now() - t0) / 1000) };
}

const id = (t: Test) => `${t.module}: ${t.name}`;
const ok = (t: Test) => t.failed === 0;
const expected: Record<string, string> = { native: "native", plateau: "opfs", fallback: "indexeddb" };
const report: Record<string, Record<string, { backend: string; seconds: number; tests: Test[] }>> = {};
let bad = false;

for (const b of browsers) {
  report[b] = {};
  for (const impl of impls) {
    const r = await runPage(b, impl);
    report[b][impl] = r;
    const passed = r.tests.filter(ok).length;
    console.log(`[${b}] ${impl.padEnd(8)} Dexie ${r.version}: ${passed}/${r.tests.length} pass (${r.seconds} s, backend ${r.backend})`);
    if (r.version !== DEXIE_VERSION) bad = true;
    if (r.backend !== expected[impl]) {
      console.log(`[${b}] ${impl}: ran on backend ${r.backend}, expected ${expected[impl]}`);
      bad = true;
    }
    if (impl === "native" || verbose) for (const t of r.tests) if (!ok(t)) console.log(`    FAIL ${id(t)}: ${t.messages.join(" | ")}`);
  }
  const native = report[b].native ? new Map(report[b].native.tests.map((t) => [id(t), ok(t)])) : null;
  for (const impl of impls) {
    if (impl === "native") continue;
    const r = report[b][impl];
    const seen = new Set(r.tests.map(id));
    for (const t of r.tests) {
      const nat = native?.get(id(t));
      if (ok(t) || nat === false) {
        if (ok(t) && nat === false) console.log(`[${b}] ${impl} passes where native fails: ${id(t)}`);
        continue;
      }
      const k = impl === "plateau" ? KNOWN[id(t)] : undefined;
      console.log(`[${b}] ${impl} DIFFERS${k ? ` (known: ${k})` : ""}: ${id(t)}: ${t.messages.join(" | ")}`);
      if (!k) bad = true;
    }
    if (native && !filter) {
      for (const n of native.keys()) {
        if (!seen.has(n)) {
          console.log(`[${b}] ${impl} never ran: ${n}`);
          bad = true;
        }
      }
    }
  }
}
if (jsonOut) await writeFile(jsonOut, JSON.stringify(report, null, 2));
await server.close();
process.exit(bad ? 1 : 0);
