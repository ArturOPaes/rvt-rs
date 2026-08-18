#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'USAGE'
Usage: tools/quality.sh [--quick|--full|--coverage-only]

Runs the local pre-push quality gate.

Modes:
  --quick          fmt, clippy, rustdoc, and the normal workspace test suite.
  --full           quick gate plus benchmark compile checks.
  --coverage-only  skip fmt/clippy/doc/test/audit/deny and run only the
                    cargo-llvm-cov step below. Used by the CI "cargo llvm-cov"
                    job so the report-generation logic has one source of
                    truth between local runs and CI.

Optional tools:
  cargo-audit is run when installed. Set RVT_REQUIRE_AUDIT=1 to fail if it is
  missing.
  cargo-deny is run when installed. Set RVT_REQUIRE_DENY=1 to fail if it is
  missing.
  cargo-llvm-cov is run when installed (install with
  `cargo install cargo-llvm-cov` plus `rustup component add
  llvm-tools-preview`). Set RVT_REQUIRE_COVERAGE=1 to fail if it is missing.
  Produces an HTML + lcov + text-summary report under target/llvm-cov/.
  src/wasm.rs is excluded from measurement (WASM glue only exercised via the
  browser wasm-bindgen harness, never under `cargo test`). CLI binaries'
  main()/arg-parsing plumbing (src/bin/*.rs) and defensive
  unreachable!()/panic!() invariant guards are NOT excluded from measurement
  but are expected to read low or 0% — they are integration surfaces, not
  unit-testable in isolation; the report says so. There is no pass/fail
  coverage threshold yet — see docs/coverage-baseline.md.

Corpus-heavy tests remain opt-in through RVT_SAMPLES_DIR and
RVT_PROJECT_CORPUS_DIR; without those directories they skip gracefully. The
coverage report's first lines say whether those variables were set for that
run — coverage measured without the corpus is a lower-bound number, not the
real figure, because the heaviest tests skipped.
USAGE
}

mode="quick"
case "${1:-}" in
    "")
        ;;
    --quick)
        mode="quick"
        ;;
    --full)
        mode="full"
        ;;
    --coverage-only)
        mode="coverage-only"
        ;;
    -h|--help)
        usage
        exit 0
        ;;
    *)
        usage >&2
        exit 2
        ;;
esac

run() {
    printf '\n==> %s\n' "$*"
    "$@"
}

if [[ "$mode" != "coverage-only" ]]; then
    run cargo fmt --all -- --check
    run cargo clippy --workspace --all-targets --all-features -- -D warnings
    run env RUSTDOCFLAGS="-D warnings" cargo doc --no-deps --lib
    run cargo test --workspace --all-targets --all-features
fi

run_optional() {
    local name="$1"
    local require_var="$2"
    local install_hint="$3"
    shift 3

    if ! command -v "$name" >/dev/null 2>&1; then
        if [[ "${!require_var:-0}" == "1" ]]; then
            echo "$name is required but not installed. Install with: $install_hint" >&2
            exit 1
        fi
        echo "==> $name skipped: command is not installed"
        echo "    Install with: $install_hint"
        return
    fi

    printf '\n==> %s\n' "$*"
    set +e
    local output
    output="$("$@" 2>&1)"
    local status=$?
    set -e

    if [[ "$status" -eq 0 ]]; then
        printf '%s\n' "$output"
        return
    fi

    if grep -qi "read-only path" <<<"$output"; then
        if [[ "${!require_var:-0}" == "1" ]]; then
            printf '%s\n' "$output" >&2
            exit "$status"
        fi
        echo "==> $name skipped: advisory database is on a read-only path in this environment"
        echo "    Re-run outside the sandbox, or set $require_var=1 to make this failure strict."
        return
    fi

    printf '%s\n' "$output" >&2
    exit "$status"
}

if [[ "$mode" != "coverage-only" ]]; then
    if command -v cargo-audit >/dev/null 2>&1; then
        run_optional cargo-audit RVT_REQUIRE_AUDIT "cargo install cargo-audit" cargo audit
    elif [[ "${RVT_REQUIRE_AUDIT:-0}" == "1" ]]; then
        echo "cargo-audit is required but not installed. Install with: cargo install cargo-audit" >&2
        exit 1
    else
        echo "==> cargo audit skipped: cargo-audit is not installed"
        echo "    Install with: cargo install cargo-audit"
    fi

    if command -v cargo-deny >/dev/null 2>&1; then
        run_optional cargo-deny RVT_REQUIRE_DENY "cargo install cargo-deny" cargo deny check
    elif [[ "${RVT_REQUIRE_DENY:-0}" == "1" ]]; then
        echo "cargo-deny is required but not installed. Install with: cargo install cargo-deny" >&2
        exit 1
    else
        echo "==> cargo deny skipped: cargo-deny is not installed"
        echo "    Install with: cargo install cargo-deny"
    fi
fi

# PER-1159: per-file coverage report. src/wasm.rs is excluded from
# measurement below because it only compiles under --features wasm and is
# only ever exercised via the browser wasm-bindgen harness, not `cargo
# test`; the regex is defense-in-depth in case a future run adds
# --all-features here. CLI binaries (src/bin/*.rs) and defensive
# unreachable!()/panic!() invariant guards are deliberately left IN the
# measurement — the report below states that plainly instead of hiding it
# behind a silent exclusion.
run_coverage() {
    local corpus_note="WITHOUT corpus (RVT_SAMPLES_DIR and RVT_PROJECT_CORPUS_DIR are both unset — corpus-gated tests skip gracefully, so this number is a LOWER BOUND, not the real figure)"
    if [[ -n "${RVT_SAMPLES_DIR:-}" || -n "${RVT_PROJECT_CORPUS_DIR:-}" ]]; then
        corpus_note="WITH corpus (RVT_SAMPLES_DIR=${RVT_SAMPLES_DIR:-<unset>}, RVT_PROJECT_CORPUS_DIR=${RVT_PROJECT_CORPUS_DIR:-<unset>})"
    fi

    printf '\n==> cargo llvm-cov (lib + bins) — %s\n' "$corpus_note"
    mkdir -p target/llvm-cov
    # cargo-llvm-cov rejects combining --html with --lcov in one invocation,
    # so emit the HTML report first, then reuse the same profile data (via
    # --no-run) for the lcov + text summary — one instrumented test run,
    # not three.
    cargo llvm-cov --lib --bins \
        --ignore-filename-regex '(^|/)src/wasm\.rs$' \
        --html --output-dir target/llvm-cov/html
    cargo llvm-cov report \
        --ignore-filename-regex '(^|/)src/wasm\.rs$' \
        --lcov --output-path target/llvm-cov/lcov.info
    cargo llvm-cov report \
        --ignore-filename-regex '(^|/)src/wasm\.rs$' \
        --summary-only >target/llvm-cov/summary.body.txt

    {
        echo "Corpus for this run: $corpus_note"
        echo "Excluded from measurement: src/wasm.rs (WASM glue, only exercised via the browser wasm-bindgen harness)"
        echo "Included but expected low/0%: src/bin/*.rs main()/arg-parsing plumbing (clap wiring) and unreachable!()/panic!() invariant guards — integration surfaces, not unit-testable in isolation"
        echo
        cat target/llvm-cov/summary.body.txt
    } >target/llvm-cov/summary.txt
    rm -f target/llvm-cov/summary.body.txt
    cat target/llvm-cov/summary.txt
}

if command -v cargo-llvm-cov >/dev/null 2>&1; then
    run_coverage
elif [[ "${RVT_REQUIRE_COVERAGE:-0}" == "1" ]]; then
    echo "cargo-llvm-cov is required but not installed. Install with: cargo install cargo-llvm-cov (and rustup component add llvm-tools-preview)" >&2
    exit 1
else
    echo "==> cargo llvm-cov skipped: cargo-llvm-cov is not installed"
    echo "    Install with: cargo install cargo-llvm-cov (and rustup component add llvm-tools-preview)"
fi

if [[ "$mode" == "full" ]]; then
    run cargo bench --no-run
fi

printf '\nquality gate passed (%s)\n' "$mode"
