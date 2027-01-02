#!/bin/sh
# npm ci で入れずに npx で取ってくるのは、cloud の既定の Node が engines に合わず、.npmrc の engine-strict で止まるため
set -eu

[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0

cd "$(dirname "$0")/.."

version=$(node -p "require('./package-lock.json').packages['node_modules/lefthook'].version")
npx --yes "lefthook@$version" install
