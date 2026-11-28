// Gets Dexie's own unit tests for the pinned Dexie version and bundles them for the test page.
//
// The tests are not in Dexie's npm package, so they come from the GitHub tarball of the commit the
// npm release was built from (`gitHead` of dexie@4.4.7). The Dexie under test is the npm package
// (`node_modules/dexie/dist/dexie.js`), the file apps install. Everything lands in `dexie/vendor/`
// (gitignored); a second run reuses it.

import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

export const DEXIE_VERSION = "4.4.7";
/** `npm view dexie@4.4.7 gitHead`: the tag v4.4.7. */
export const DEXIE_COMMIT = "da6b2b820f5514dd0ac73d773f7e99d4aeafc0a9";

const here = dirname(fileURLToPath(import.meta.url));
export const vendor = join(here, "vendor");
const src = join(vendor, `Dexie.js-${DEXIE_COMMIT}`);
const require = createRequire(import.meta.url);

async function fetchTests(): Promise<void> {
  if (existsSync(join(src, "test", "tests-all.js"))) return;
  await mkdir(vendor, { recursive: true });
  const url = `https://codeload.github.com/dexie/Dexie.js/tar.gz/${DEXIE_COMMIT}`;
  console.log(`[dexie] fetching Dexie's tests at ${DEXIE_COMMIT.slice(0, 7)} (v${DEXIE_VERSION}) from ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`[dexie] ${url}: HTTP ${res.status}`);
  const tgz = join(vendor, "dexie.tar.gz");
  await writeFile(tgz, new Uint8Array(await res.arrayBuffer()));
  const tar = Bun.spawnSync(["tar", "-xzf", tgz, "-C", vendor, `Dexie.js-${DEXIE_COMMIT}/test`, `Dexie.js-${DEXIE_COMMIT}/src`]);
  if (tar.exitCode !== 0) throw new Error(`[dexie] tar: ${tar.stderr.toString()}`);
  await rm(tgz);
}

/** Builds the tests as Dexie's own `just-build test` does: `tsc` with Dexie's test/tsconfig.json
 * (ES5, which also turns the tests' reassigned `const`s into `var`s), then one bundle,
 * `vendor/bundle.js` (Vite's bundler, as Dexie's rollup), in which `dexie` and `QUnit` stay the
 * page's globals, as in Dexie's rollup config (`globals: { dexie: "Dexie", QUnit: "QUnit" }`).
 * tslib's helpers are inlined instead of imported. */
async function bundle(): Promise<void> {
  const tmp = join(vendor, "tmp");
  await rm(tmp, { recursive: true, force: true });
  const tsc = Bun.spawnSync([require.resolve("typescript/bin/tsc"), "-p", join(src, "test", "tsconfig.json"), "--outDir", tmp, "--importHelpers", "false", "--sourceMap", "false"]);
  const entry = join(tmp, "test", "tests-all.js");
  if (!existsSync(entry)) throw new Error(`[dexie] tsc wrote no ${entry}:\n${tsc.stdout.toString()}${tsc.stderr.toString()}`);
  await build({
    configFile: false,
    logLevel: "warn",
    plugins: [
      {
        name: "dexie-src",
        // tsc emits only the parts of Dexie's src/ it compiles; the tests' few imports of it
        // (helpers such as deepClone and NativePromise) are taken from the source.
        resolveId(id) {
          return id.startsWith("../src/") ? Bun.resolveSync(id, join(src, "test")) : null;
        },
      },
      {
        name: "qunit-module",
        // Some test files call QUnit's global `module(...)` without importing it. Rollup leaves an ES
        // module's free `module` alone; Vite's bundler takes it for CommonJS's. Import it instead.
        transform(code, id) {
          if (!id.startsWith(tmp) || !/^module\(/m.test(code)) return null;
          const imp = /import\s*\{([^}]*)\}\s*from\s*['"]QUnit['"]/.exec(code);
          if (imp && /\bmodule\b/.test(imp[1])) return null;
          return { code: `import { module } from 'QUnit';\n${code}`, map: null };
        },
      },
    ],
    build: {
      outDir: vendor,
      emptyOutDir: false,
      minify: false,
      target: "es2022",
      lib: { entry, formats: ["iife"], name: "dexieTests", fileName: () => "bundle.js" },
      rollupOptions: {
        external: ["dexie", "QUnit"],
        // strict: as rollup's default output, which Dexie's own build uses (RangeSet() called
        // without `new` relies on `this` being undefined).
        output: { globals: { dexie: "Dexie", QUnit: "QUnit" }, strict: true },
        // Every test file is imported for its side effects, which plateaudb's package.json (the
        // nearest one) says its files have none of.
        treeshake: false,
      },
    },
  });
}

export async function prepare(): Promise<void> {
  await fetchTests();
  const installed = JSON.parse(await readFile(require.resolve("dexie/package.json"), "utf8")).version;
  if (installed !== DEXIE_VERSION) throw new Error(`[dexie] node_modules has dexie ${installed}, the tests are for ${DEXIE_VERSION}: run bun install`);
  await copyFile(require.resolve("dexie/dist/dexie.js"), join(vendor, "dexie.js"));
  await copyFile(require.resolve("qunitjs/qunit/qunit.js"), join(vendor, "qunit.js"));
  await copyFile(join(src, "test", "worker.js"), join(vendor, "worker.js"));
  await bundle();
}

if (import.meta.main) await prepare();
