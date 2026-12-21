#!/usr/bin/env bash
set -euo pipefail

sha=${1:?Pass the full Git commit SHA}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
standalone=.next/standalone
cp -a public "$standalone/"
mkdir -p "$standalone/.next" "$standalone/scripts"
cp -a .next/static "$standalone/.next/"
cp -a migrations "$standalone/"
cp scripts/migrate.mjs "$standalone/scripts/"
printf '%s\n' "$sha" > "$standalone/.release-sha"
test -f "$standalone/node_modules/mysql2/package.json"
env_asset=$(find "$standalone" -name '.env*' -print -quit)
if [[ -n "$env_asset" ]]; then
  printf 'Refusing to package environment files.\n' >&2
  exit 1
fi
tar -C "$standalone" -czf 42timer.tar.gz .
sha256sum 42timer.tar.gz > 42timer.tar.gz.sha256
