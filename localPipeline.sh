#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs every install, lint, test and build step of the project (REQ-012).
# Usage: ./localPipeline.sh
# CI splits the same run into parallel jobs (D-026) with two settings:
#   PIPELINE_PART=all     every step (the default; use it locally)
#   PIPELINE_PART=checks  every step except the browser tests
#   PIPELINE_PART=e2e     Node dependencies, build and the browser tests of no other part
#   PIPELINE_PART=drive   the same with the full-game tests about vehicles and the police only
#   PIPELINE_PART=touch   the same with the touch devices and the driving and movement scenes only
#   PIPELINE_PART=scenes  the same with the other scenes only
#   PW_SHARD=2/3          run only this share of the browser tests of the part
# It stops at the first failed step with a nonzero exit code.
# It is done when the last line reads "localPipeline: PASS".
set -euo pipefail

fail() {
  printf 'localPipeline: FAIL: %s\n' "$1" >&2
  exit 1
}

# The script is tested with Bash 5.2 (CI) and 5.3; older versions are not supported.
IFS=. read -r bash_major bash_minor _ <<<"$BASH_VERSION"
if ((bash_major < 5 || (bash_major == 5 && bash_minor < 1))); then
  fail "Bash 5.1 or later is required (found $BASH_VERSION)"
fi

cd "$(dirname "$0")"

part="${PIPELINE_PART:-all}"
case "$part" in
  all | checks | e2e | drive | touch | scenes) ;;
  *) fail "unknown PIPELINE_PART \"$part\" (use all, checks, e2e, drive, touch or scenes)" ;;
esac
shard_args=()
if [[ -n "${PW_SHARD:-}" ]]; then
  if [[ ! "$PW_SHARD" =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]] ||
    ((BASH_REMATCH[1] > BASH_REMATCH[2])); then
    fail "PW_SHARD must look like 2/3, not \"$PW_SHARD\""
  fi
  shard_args=("--shard=$PW_SHARD")
  # Playwright shares by the number of tests, but some tests take longer than others. These are the
  # numbers of tests that give the CI jobs of a part the same time (D-026). To renew them, see
  # docs/testing.md#share-the-tests-between-the-ci-jobs.
  weights=""
  case "$part/${BASH_REMATCH[2]}" in
    e2e/3) weights="80:60:51" ;;
    drive/4) weights="17:19:29:29" ;;
    touch/2) weights="40:36" ;;
    scenes/2) weights="27:24" ;;
    *) ;;
  esac
  if [[ -n "$weights" ]]; then
    export PWTEST_SHARD_WEIGHTS="$weights"
  fi
fi

# Keep browsers of other projects in the shared Playwright cache.
export PLAYWRIGHT_SKIP_BROWSER_GC=1

# npm 12 prints an "npm notice run ..." line for every npm and npx call.
# Show warnings and errors only, so real warnings stand out.
export npm_config_loglevel=warn

step() {
  printf '\n==> %s\n' "$1"
}

# Start one command of a group. in_parallel below runs the group.
start_job() {
  local name="$1" index="${#job_names[@]}"
  shift
  job_names+=("$name")
  (
    set +m
    local TIMEFORMAT="    $name: %3Rs"
    time "$@" || exit "$?"
  ) >"$results_dir/$index" 2>&1 &
  job_pids[$!]="$index"
}

# Kill the process group of one job. "kill -- -1" would signal every process of the user, so
# anything but a plain pid above 1 is refused.
kill_group() {
  [[ "$1" =~ ^[1-9][0-9]*$ && "$1" != 1 ]] || return 0
  kill -KILL -- "-$1" 2>/dev/null || true
}

cancel_jobs() {
  local pid
  for pid in "${!job_pids[@]}"; do
    # Each job has a process group so cancellation reaches its child commands.
    kill_group "$pid"
  done
  for pid in "${!job_pids[@]}"; do
    wait "$pid" 2>/dev/null || true
  done
  job_pids=()
}

# A signal most often means that a job hangs. Show which one, and what it wrote so far.
show_unfinished_jobs() {
  local index
  for index in "${job_pids[@]}"; do
    printf 'localPipeline: stopped while "%s" was running:\n' "${job_names[$index]}"
    # A job that has just started may have no file yet. That must not end the clean-up.
    cat -- "$results_dir/$index" 2>/dev/null || true
  done
}

# Run all jobs that the function "$1" starts, and print the output of each in one piece.
# Start it only as a background job: its traps and exits stay in that job.
run_jobs() {
  local results_dir pid index stopped=""
  results_dir="$(mktemp -d)"
  declare -A job_pids=()
  declare -a job_names=()
  trap 'cancel_jobs; rm -rf -- "$results_dir"' EXIT
  # Until every job is started and its pid noted, only remember a signal: the clean-up would
  # miss a job that runs but is not noted yet.
  trap 'stopped=1' INT TERM
  set -m
  "$1"
  trap 'show_unfinished_jobs; exit 1' INT TERM
  if [[ -n "$stopped" ]]; then
    show_unfinished_jobs
    exit 1
  fi

  # Poll the jobs instead of wait -n: wait -n missed jobs killed by a signal on Bash 5.3 and
  # hung with a job list on the Bash 5.2 of CI. wait "$pid" returns the saved status of an
  # ended job on every Bash version.
  # Use no "continue" or "break" here: Bash skips the commands of a trap that is due at that
  # moment, so the signal is lost and the jobs run on.
  while ((${#job_pids[@]})); do
    for pid in "${!job_pids[@]}"; do
      if kill -0 "$pid" 2>/dev/null; then
        : # It still runs.
      elif wait "$pid" 2>/dev/null; then
        unset 'job_pids[$pid]'
      else
        index="${job_pids[$pid]}"
        cancel_jobs
        cat -- "$results_dir/$index"
        fail "${job_names[$index]}"
      fi
    done
    ((${#job_pids[@]})) && sleep 0.1
  done

  for index in "${!job_names[@]}"; do
    cat -- "$results_dir/$index"
  done
}

stop_jobs() {
  kill -TERM "$jobs_pid" 2>/dev/null || true
  wait "$jobs_pid" 2>/dev/null || true
  exit "$1"
}

# Run the jobs that the function "$1" starts at the same time. The first failure stops them all.
# They run below a background job, so a signal to this shell runs the trap at once. The trap
# forwards it as TERM (a background job ignores INT) and waits until the jobs are cleaned up.
in_parallel() {
  run_jobs "$1" &
  jobs_pid=$!
  trap 'stop_jobs 143' TERM
  trap 'stop_jobs 130' INT
  wait "$jobs_pid"
  trap - TERM INT
}

start_lints() {
  start_job "ruff check" ruff check .
  start_job "black --check" black --check --workers 1 .
  start_job "mypy --strict" mypy --strict pipeline tools scripts
  start_job "eslint" npx eslint .
  start_job "prettier --check" npx prettier --check --ignore-unknown "${prettier_files[@]}"
  start_job "markdownlint-cli2" npx markdownlint-cli2 "${md_files[@]}"
  # .shellcheckrc enables every optional check.
  start_job "shellcheck" shellcheck "${sh_files[@]}"
  start_job "shfmt --diff" shfmt --diff --indent 2 --case-indent "${sh_files[@]}"
  start_job "yamllint" yamllint --strict "${yaml_files[@]}"
  start_job "actionlint" actionlint
  start_job "typos" typos --force-exclude "${spell_files[@]}"
  start_job "zizmor" zizmor --offline .github/workflows
  # A cache inside the checkout: platformdirs refuses a home folder that others can write.
  # One accepted advisory: Pillow ImageMath, unused here, no fixed version yet. Remove the
  # exception with the next Pillow release (docs/maintenance-deferrals.md, MD-009).
  start_job "pip-audit" pip-audit --strict --disable-pip --no-deps --cache-dir .pip-audit-cache \
    --ignore-vuln CVE-2026-137940 -r requirements-dev.txt -r requirements-pipeline.txt
  start_job "npm audit" npm audit --include=dev --audit-level=high
}

# Vitest keeps about 2.4 of the 4 cores in CI busy and pytest one, so they should fit side by side.
# A test may then take longer than Vitest's 5 s: some need more than 4 s on a slow runner when
# Vitest runs alone.
start_tests() {
  # Vitest must not empty the folder: the other two write their reports into it.
  start_job "vitest" npm test -- --coverage.clean=false --testTimeout=20000 --hookTimeout=40000
  start_job "node --test" node --test --experimental-test-coverage \
    --test-coverage-include='pipeline/**/*.mjs' \
    --test-coverage-lines=100 --test-coverage-branches=100 \
    --test-reporter=spec --test-reporter-destination=stdout \
    --test-reporter=lcov --test-reporter-destination=coverage/mjs.lcov tests/pipeline/*.test.mjs
  # The slowest tests stand in the log, so a job that gets slow shows the reason.
  start_job "pytest" python -m pytest -q --durations=30 "${cov_args[@]}" --cov-branch --cov-report=term-missing \
    --cov-report=json:coverage/python.json --cov-fail-under=100
}

# List regular files known to git (tracked or untracked, not ignored) that match the
# patterns. Device files and broken links are skipped.
git_files() {
  local -n files="$1"
  local name
  shift
  files=()
  # shellcheck disable=SC2312 # wait "$!" below checks the exit status of git ls-files.
  while IFS= read -r -d '' name; do
    if [[ -f "$name" ]]; then
      files+=("$name")
    fi
  done < <(git ls-files -co --exclude-standard -z -- "$@")
  wait "$!" || fail "git ls-files"
}

step "Toolchain: python3 >= 3.14 (REQ-011), node >= 24.2, shellcheck"
# Each version is read into a variable first, so a failing command is not hidden in a message.
python_version="$(python3 --version 2>&1)"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 14) else 1)' ||
  fail "$python_version is older than 3.14"
node_version="$(node --version)"
node_major="$(node -p 'process.versions.node.split(".")[0]')"
node_minor="$(node -p 'process.versions.node.split(".")[1]')"
[[ "$node_major" -gt 24 || ("$node_major" -eq 24 && "$node_minor" -ge 2) ]] ||
  fail "node $node_version is older than 24.2 (the mesh encoder needs it)"
command -v shellcheck >/dev/null || fail "shellcheck is not installed"
shellcheck_version="$(shellcheck --version | sed -n 2p)"
echo "python3 ${python_version#Python }, node $node_version, $shellcheck_version"

if [[ "$part" == all || "$part" == checks ]]; then
  step "Python dependencies (.venv)"
  [[ ! -L .venv ]] || fail ".venv is a symlink"
  python3 -m venv --clear .venv
  .venv/bin/python -m pip install --quiet --disable-pip-version-check -r requirements-dev.txt
  if [[ -f requirements-pipeline.txt ]]; then
    .venv/bin/python -m pip install --quiet --disable-pip-version-check -r requirements-pipeline.txt
  fi
  export PATH="$PWD/.venv/bin:$PATH"
fi

step "Node dependencies (npm ci)"
npm ci --include=dev --no-audit --no-fund

if [[ "$part" == all || "$part" == checks ]]; then

  step "Lint and format checks (parallel)"
  prettier_files=() md_files=() sh_files=() yaml_files=() spell_files=()
  git_files prettier_files
  git_files md_files '*.md'
  git_files sh_files '*.sh'
  git_files yaml_files '*.yml' '*.yaml'
  git_files spell_files '*.py' '*.ts' '*.js' '*.mjs' '*.sh' '*.html' '*.css' '*.md' '*.yml' '*.yaml' '*.toml'
  in_parallel start_lints

  step "Licence headers: tools/check_spdx.py (REQ-010)"
  python tools/check_spdx.py

  step "Version: tools/check_version.py (REQ-014)"
  if [[ "${CI:-}" == "true" ]]; then
    python tools/check_version.py --against-parent
  else
    python tools/check_version.py
  fi

  step "Requirements and tests: tools/check_requirement_tests.py (REQ-044)"
  python tools/check_requirement_tests.py

  step "Type check: tsc --noEmit"
  npm run typecheck

  step "Unit tests with coverage (parallel, REQ-045): vitest, node --test and pytest"
  # No report of an earlier run may count.
  rm -rf -- coverage
  mkdir coverage
  cov_args=(--cov=tools)
  [[ -d pipeline ]] && cov_args+=(--cov=pipeline)
  [[ -d scripts ]] && cov_args+=(--cov=scripts)
  in_parallel start_tests

  step "Repository-wide coverage >= 99 % of lines and branches (REQ-045): tools/coverage_total.py"
  python tools/coverage_total.py --reports coverage --badges coverage/badges \
    --min-lines 99 --min-branches 99
fi

step "Build: vite build"
npm run build

if [[ "$part" == all || "$part" == checks ]]; then
  # The release does the same with its own zip.
  step "SBOM: valid SPDX 2.3 and CycloneDX 1.7 files for all that ships (REQ-060): tools/sbom.py"
  python -m zipfile -c coverage/trudering-open-world.zip dist/.
  python tools/sbom.py coverage/trudering-open-world.zip
fi

if [[ "$part" != checks ]]; then
  step "End-to-end tests: playwright (chromium)${PW_SHARD:+, shard $PW_SHARD}"
  if [[ "${CI:-}" == "true" ]]; then
    npx playwright install --with-deps chromium
  else
    npx playwright install chromium
  fi
  if [[ ("$part" == all || "$part" == e2e) && "${PW_SHARD:-1/1}" == 1/* ]]; then
    step "Performance budget: deterministic start view and bytes (REQ-001, D-025)"
    BENCH_UPDATE=0 npx playwright test -c tests/perf/bench.config.ts budget.spec.ts
  fi
  # On GitHub a run that hangs ends itself after 40 minutes. It then still writes its report, and
  # the job has 5 minutes left to upload it (D-026).
  limit_args=()
  if [[ "${CI:-}" == "true" ]]; then
    limit_args=(--global-timeout=2400000)
  fi
  npx playwright test "${shard_args[@]}" "${limit_args[@]}"
fi

printf '\nlocalPipeline: PASS\n'
