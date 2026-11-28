// The page that runs Dexie's own unit tests. `?impl=native` leaves Dexie on the browser's IndexedDB;
// `?impl=plateau` and `?impl=fallback` hand Dexie plateau's factory and key range class through
// `Dexie.dependencies`, the defaults every `new Dexie(name)` takes for its `indexedDB` and
// `IDBKeyRange` options (Dexie's constructor, src/classes/dexie/dexie.ts), so each test's database
// runs exactly as `new Dexie(name, { indexedDB: plateau, IDBKeyRange: PlateauKeyRange })` would.
// `fallback` first forces plateau onto the browser's IndexedDB. The runner reads `window.dexie`.

import { plateau, PlateauKeyRange, startRuntime } from "../src/index";

interface Test {
  module: string;
  name: string;
  passed: number;
  failed: number;
  total: number;
  ms: number;
  messages: string[];
}

declare global {
  interface Window {
    Dexie: any;
    QUnit: any;
    dexie?: { impl: string; backend: string; version: string; tests: Test[]; done: boolean };
  }
}

const search = new URLSearchParams(location.search);
const impl = search.get("impl") ?? "native";
const status = document.getElementById("status")!;
const { Dexie, QUnit } = window;
const state = (window.dexie = { impl, backend: "native", version: Dexie.semVer as string, tests: [] as Test[], done: false });

if (impl !== "native") {
  if (impl === "fallback") startRuntime({ backend: "indexeddb" });
  Dexie.dependencies.indexedDB = plateau;
  Dexie.dependencies.IDBKeyRange = PlateauKeyRange;
  state.backend = await plateau.chooseBackend();
}

let messages: string[] = [];
QUnit.log((d: { result: boolean; message?: string; actual?: unknown; expected?: unknown; source?: string }) => {
  if (d.result) return;
  let detail = "";
  if ("expected" in d && d.expected !== undefined) {
    try {
      detail = ` (expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.actual)})`;
    } catch {
      detail = "";
    }
  }
  messages.push(`${d.message ?? ""}${detail}`.slice(0, 600));
});
QUnit.testStart(() => {
  messages = [];
  status.textContent = `running ${state.tests.length + 1}`;
});
QUnit.testDone((d: { module: string; name: string; passed: number; failed: number; total: number; runtime: number }) => {
  state.tests.push({ module: d.module, name: d.name, passed: d.passed, failed: d.failed, total: d.total, ms: d.runtime, messages });
});
QUnit.done(() => {
  state.done = true;
  status.textContent = "done";
});

const s = document.createElement("script");

s.src = "/vendor/bundle.js";
await new Promise((resolve, reject) => {
  s.onload = resolve;
  s.onerror = reject;
  document.body.append(s);
});
// `?filter=text` runs only the tests whose module or name holds it (QUnit's own filter).
if (search.get("filter")) QUnit.config.filter = search.get("filter");
QUnit.start();
