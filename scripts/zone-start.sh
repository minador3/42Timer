#!/usr/bin/env bash
set -euo pipefail
umask 077

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
env_file="$root/shared/production.env"
[[ -f "$env_file" && "$(stat -c %a "$env_file")" == 600 ]]
cd "$root/current"
export RELEASE_SHA
RELEASE_SHA=$(cat .release-sha)
unset DATABASE_URL DATABASE_SSL SESSION_SECRET FORTYTWO_CLIENT_ID FORTYTWO_CLIENT_SECRET
unset FORTYTWO_REDIRECT_URI NEXT_PUBLIC_APP_URL DEV_DEMO_LOGIN NODE_ENV PORT HOSTNAME
exec node --env-file="$env_file" server.js
