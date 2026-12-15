#!/usr/bin/env bash
set -euo pipefail

root="$HOME/apps/42timer"
cd -P "$root/current"
export HOSTNAME=127.0.0.1 PORT=4242 NODE_ENV=production
exec node --env-file="$root/shared/.env.production" server.js
