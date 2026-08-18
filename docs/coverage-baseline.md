# Coverage baseline

`tools/quality.sh` and the `cargo llvm-cov` CI job (`.github/workflows/ci.yml`)
both run [`cargo-llvm-cov`](https://github.com/taiki-e/cargo-llvm-cov) over
`--lib --bins` and publish an HTML + lcov + text-summary report under
`target/llvm-cov/` (CI uploads it as the `coverage-report` artifact). This
file is the first recorded baseline, so the next change to this number has
something to compare against. It is **not** a merge gate — see "No gate yet"
below.

## Reading these numbers

Coverage measured **without** `RVT_SAMPLES_DIR` / `RVT_PROJECT_CORPUS_DIR`
set is a lower bound, not the real figure: the corpus-gated tests (walker,
reader, `elem_table`, `object_graph`, `corpus`, most `src/bin/*` CLI
integration paths) skip gracefully when those directories are absent, so
their code shows as uncovered even though real corpus runs exercise it. The
report's first lines always say which case a given run is.

## 2026-08-18 baseline

Local run, `cargo-llvm-cov 0.8.7`, **without** the corpus
(`RVT_SAMPLES_DIR` / `RVT_PROJECT_CORPUS_DIR` both unset — lower bound only):

| Metric    | Covered / Total | %      |
|-----------|------------------|--------|
| Lines     | 18,122 / 23,508  | 77.09% |
| Regions   | 24,977 / 33,094  | 75.47% |
| Functions | 1,493 / 1,933    | 77.24% |

This is the local, corpus-free number — deliberately the pessimistic case.
The CI `coverage` job runs the same command **with** both corpora fetched
(`phi-ag/rvt` + `magnetar-io/revit-test-datasets`), so its number in the
`coverage-report` artifact from the first run on `main` is the more accurate
figure and should replace the table above once available. Update this file
when that happens; keep both numbers if the corpus-free one stays useful as
a fast local sanity check.

Notably low even with the corpus present, because they're gated on inputs
CI doesn't (yet) provide or are inherently error-path-heavy:
`class_index.rs`, `ifc/mod.rs` (dispatch table with many arms exercised only
by specific element classes), `reader.rs` and `corpus.rs` (much of their
branches are malformed-file error paths).

## Exclusions

- **`src/wasm.rs`** — excluded from measurement via
  `--ignore-filename-regex '(^|/)src/wasm\.rs$'`. It only compiles under
  `--features wasm` (see `src/lib.rs`) and is exercised exclusively through
  the browser `wasm-bindgen` harness (`viewer/`), never under `cargo test`.
  Neither `tools/quality.sh` nor the coverage CI job builds with
  `--features wasm`, so this file is normally absent from the build anyway;
  the regex is defense-in-depth in case that ever changes.
- **`src/bin/*.rs` CLI entry points** — deliberately **not** excluded. Two of
  the fifteen binaries (`rvt_write.rs`, `rvt_corpus.rs`) carry real unit
  tests for non-trivial logic (base64 codec, patch manifests, corpus
  triage) and show meaningful coverage. The other thirteen are thin `clap`
  argument-parsing plus a call into the library and read at or near 0% —
  that's expected: they're integration surfaces exercised by running the
  binary end-to-end (which the corpus-backed CI jobs elsewhere in
  `ci.yml` do, functionally, without instrumented coverage), not by unit
  tests in isolation. The report text banner says this explicitly so a 0%
  file doesn't read as a gap that needs a test.
- **Invariant guards** (`unreachable!()`, `panic!()` for states considered
  impossible) — not excluded, no dedicated regex for these (the codebase
  doesn't currently have enough of them concentrated anywhere to be worth
  a blanket regex). They show as missed regions/branches by nature: they
  exist specifically to never execute. Treat isolated missed branches next
  to an `unreachable!()`/invariant `panic!()` as expected, not as a gap to
  chase with a synthetic test that forces impossible state.

## No gate yet

There is intentionally no CI failure threshold on coverage percentage. A
percentage gate before a baseline exists produces decorative tests written
to satisfy the gate rather than to catch real regressions — the outcome
this measurement effort exists to avoid. Once this baseline has stood for a
while and the corpus-backed number is in hand, a floor can be proposed
(e.g. "don't regress below the last recorded corpus-backed run") as a
separate, deliberate decision — not bundled into this ticket.
