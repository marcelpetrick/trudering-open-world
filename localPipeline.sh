#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs every install, lint, test and build step of the project (REQ-012).
# Usage: ./localPipeline.sh
# It stops at the first failure with a nonzero exit code.
# It is done when the last line reads "localPipeline: PASS".
set -euo pipefail

cd "$(dirname "$0")"

# Keep browsers of other projects in the shared Playwright cache.
export PLAYWRIGHT_SKIP_BROWSER_GC=1

# npm 12 prints an "npm notice run ..." line for every npm and npx call.
# Show warnings and errors only, so real warnings stand out.
export npm_config_loglevel=warn

step() {
  printf '\n==> %s\n' "$1"
}

fail() {
  printf 'localPipeline: FAIL: %s\n' "$1" >&2
  exit 1
}

# List regular files known to git (tracked or untracked, not ignored) that match the
# patterns. Device files and broken links are skipped.
git_files() {
  local name
  while IFS= read -r -d '' name; do
    if [[ -f "$name" ]]; then
      printf '%s\n' "$name"
    fi
  done < <(git ls-files -co --exclude-standard -z -- "$@")
}

step "Toolchain: python3 >= 3.14 (REQ-011), node >= 24, shellcheck"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 14) else 1)' ||
  fail "python3 $(python3 --version 2>&1) is older than 3.14"
node_major="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$node_major" -ge 24 ]] || fail "node $(node --version) is older than 24"
command -v shellcheck >/dev/null || fail "shellcheck is not installed"
echo "python3 $(python3 --version | cut -d' ' -f2), node $(node --version), $(shellcheck --version | sed -n 2p)"

step "Python dependencies (.venv)"
[[ -x .venv/bin/python ]] || python3 -m venv .venv
.venv/bin/python -m pip install --quiet --disable-pip-version-check -r requirements-dev.txt
if [[ -f requirements-pipeline.txt ]]; then
  .venv/bin/python -m pip install --quiet --disable-pip-version-check -r requirements-pipeline.txt
fi
export PATH="$PWD/.venv/bin:$PATH"

step "Node dependencies (npm ci)"
npm ci --no-audit --no-fund

step "Python lint: ruff check"
ruff check .

step "Python format: black --check"
black --check --workers 1 .

step "TypeScript, JSON, YAML, CSS, HTML lint: eslint"
npx eslint .

step "Format: prettier --check"
mapfile -t prettier_files < <(git_files)
npx prettier --check --ignore-unknown "${prettier_files[@]}"

step "Markdown lint: markdownlint-cli2"
mapfile -t md_files < <(git_files '*.md')
npx markdownlint-cli2 "${md_files[@]}"

step "Shell lint: shellcheck"
mapfile -t sh_files < <(git_files '*.sh')
shellcheck "${sh_files[@]}"

step "YAML lint: yamllint"
mapfile -t yaml_files < <(git_files '*.yml' '*.yaml')
yamllint --strict "${yaml_files[@]}"

step "Workflow lint: actionlint"
actionlint

step "Licence headers: tools/check_spdx.py (REQ-010)"
python tools/check_spdx.py

step "Version: tools/check_version.py (REQ-014)"
if [[ "${CI:-}" == "true" ]]; then
  python tools/check_version.py --against-parent
else
  python tools/check_version.py
fi

step "Type check: tsc --noEmit"
npm run typecheck

step "TypeScript unit tests with coverage >= 99 % lines: vitest"
npx vitest run --coverage

step "Python tests with coverage >= 99 %: pytest"
cov_args=(--cov=tools)
[[ -d pipeline ]] && cov_args+=(--cov=pipeline)
python -m pytest -q "${cov_args[@]}" --cov-report=term-missing --cov-fail-under=99

step "Build: vite build"
npm run build

step "End-to-end tests: playwright (chromium)"
if [[ "${CI:-}" == "true" ]]; then
  npx playwright install --with-deps chromium
else
  npx playwright install chromium
fi
npx playwright test

printf '\nlocalPipeline: PASS\n'
