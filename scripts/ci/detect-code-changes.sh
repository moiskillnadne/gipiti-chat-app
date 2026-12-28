#!/usr/bin/env bash
# Tells a workflow whether a change touches anything besides documentation, so that the slow jobs
# can be skipped. Writes `code=false` to $GITHUB_OUTPUT only when every changed file is
# documentation; any doubt or error means `code=true`, "run the tests".
# `content/blog/**` is part of the site and does not count as documentation.
#
# Env: EVENT_NAME (`pull_request` or `push`), BEFORE_SHA (the commit a push started from).
# A `pull_request` checkout needs `fetch-depth: 2`.
set -uo pipefail

# docs/, .claude/, reports/, any CLAUDE.md and the Markdown files of the repository root.
readonly DOCUMENTATION_PATTERN='^(docs|\.claude|reports)/|(^|/)CLAUDE\.md$|^[^/]+\.md$'

find_base_commit() {
  case "${EVENT_NAME:-}" in
    pull_request)
      # The checkout is the merge commit of the pull request: `HEAD^1` is the base branch.
      git rev-parse --verify --quiet 'HEAD^2' > /dev/null && git rev-parse --verify 'HEAD^1'
      ;;
    push)
      [[ -n "${BEFORE_SHA:-}" ]] &&
        git fetch --quiet --no-tags --depth=1 origin "${BEFORE_SHA}" &&
        echo "${BEFORE_SHA}"
      ;;
    *) return 1 ;;
  esac
}

has_code_changes=true

# `--no-renames` lists both sides of a move, so code moved into `docs/` still counts as code.
if base="$(find_base_commit)" &&
  changed_files="$(git -c core.quotePath=false diff --name-only --no-renames "${base}" HEAD)" &&
  [[ -n "${changed_files}" ]]; then
  grep -qvE "${DOCUMENTATION_PATTERN}" <<< "${changed_files}"
  # 1: no line is anything but documentation. 2 is a grep failure: run the tests.
  if [[ $? -eq 1 ]]; then
    has_code_changes=false
  fi
fi

echo "code=${has_code_changes}" | tee -a "${GITHUB_OUTPUT:-/dev/null}"
