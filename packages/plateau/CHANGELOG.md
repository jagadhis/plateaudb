# Changelog

All notable changes to `plateaudb`. Versions follow [Semantic Versioning](https://semver.org/); while
the version is 0.x, a minor version may change the API, the `columns` declaration or the file
format.

## 0.4.0

npm goes from 0.2.0 straight to 0.4.0; 0.3.0 was never published, and its changes are listed here.

- Runs under Dexie: Dexie 4.4.7's own 317 unit tests pass 316 on OPFS in Chromium, WebKit and
  Firefox, and 317 on the fallback. The one difference is `CryptoKey` (see Known limits). Inject
  plateau through `Dexie.dependencies`; the README's "Use with Dexie" shows how.
- `getAll` and `getAllKeys` take IndexedDB 3.0's `{ query, count, direction }` form.
- `databases()` lists databases on OPFS.
- `Blob` and `File` values are stored.
- Included from 0.3.0:
  - A key stored as `-0` comes back as `-0` on OPFS; `-0` and `0` stay one key for order,
    equality and unique indexes. Stores written by 0.2.0 read unchanged.
  - **No downgrade:** once a store holds a `-0` key, 0.2.0 cannot read it (`UnknownError`).
  - Firefox measured: 91 of 91 conformance tests on OPFS.

## 0.2.0

- Where plateau's engine cannot run (no OPFS sync access handle, module workers or WebAssembly
  SIMD, or a WebKit ephemeral session), every call goes to the browser's own `indexedDB` instead
  of failing. `plateau.backend` says which one runs; `startRuntime({ backend: "opfs" })` turns the
  fallback off. Data on one backend is not visible on the other.

## 0.1.0

- First release: an `IDBFactory` on OPFS with a Rust/WASM engine in a worker, `store.query` for
  multi-key queries, several tabs through one leader, a memory budget, MIT licence.
