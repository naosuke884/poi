#!/bin/sh
# Claude Code の cloud のセッションの始まりに、git のフック(lefthook.yml)を入れる。
# cloud のセッションは毎回まっさらな clone から始まり、node_modules も無いので、
# package-lock.json と同じ版の lefthook を npx で取ってきて install する。
# (npm ci にしないのは、cloud の既定の Node が engines に合わず、.npmrc の engine-strict で止まるため)
set -eu

[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0

cd "$(dirname "$0")/.."

version=$(node -p "require('./package-lock.json').packages['node_modules/lefthook'].version")
npx --yes "lefthook@$version" install
