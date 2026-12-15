#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$HOME/apps/42timer"
repository=https://github.com/minador3/42Timer
release_dir="$root/releases"

if [[ "${1:-}" == --watch ]]; then
  while true; do
    bash "$0" || printf '42Timer deployment check failed\n' >&2
    sleep 120
  done
fi

exec 9>"$root/deploy.lock"
flock -n 9 || exit 0

main_sha() {
  git ls-remote --exit-code "$repository.git" refs/heads/main | cut -f1
}

sha=$(main_sha)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
release="$release_dir/$sha"
previous=$(readlink "$root/current" || true)
[[ "$previous" != "$release" ]] || exit 0
[[ ! -f "$release_dir/$sha.failed" ]] || exit 0

work=$(mktemp -d "$release_dir/.incoming.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
url="$repository/releases/download/zone-$sha"
status=$(curl -sSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 30 -o "$work/42timer.tar.gz.sha256" \
  -w '%{http_code}' "$url/42timer.tar.gz.sha256")
[[ "$status" != 404 ]] || exit 0
[[ "$status" == 200 ]]
curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 90 -o "$work/42timer.tar.gz" "$url/42timer.tar.gz"
read -r checksum _ < "$work/42timer.tar.gz.sha256"
[[ "$checksum" =~ ^[0-9a-f]{64}$ ]]
printf '%s  %s\n' "$checksum" "$work/42timer.tar.gz" | sha256sum --check --status

mkdir "$work/app"
tar --no-same-owner -xzf "$work/42timer.tar.gz" -C "$work/app"
test -f "$work/app/server.js"
test -f "$work/app/.next/BUILD_ID"
[[ "$(main_sha)" == "$sha" ]] || exit 0
if [[ ! -d "$release" ]]; then
  mv -T "$work/app" "$release"
fi

switch_release() {
  ln -s "$1" "$work/current"
  mv -Tf "$work/current" "$root/current"
}

start_app() {
  if [[ "$(pm2 pid 42timer)" =~ ^[1-9][0-9]*$ ]]; then
    pm2 restart 42timer
  else
    pm2 start "$root/start.sh" --name 42timer --interpreter /bin/bash
  fi
}

check_app() {
  local host
  host=$(vs-loopback-ip -4)
  for attempt in {1..15}; do
    if curl -fsS --max-time 2 "http://$host:4242/api/health" > "$work/health" &&
      jq -e '.ok == true and .status == "ready"' "$work/health" > /dev/null &&
      curl -fsS --max-time 2 -o /dev/null "http://$host:4242/"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

switch_release "$release"
if { [[ -n "$previous" ]] || pm2 stop 42timer-preview; } && start_app && check_app; then
  printf 'Deployed %s\n' "$sha"
  exit 0
fi

printf 'Deployment failed for %s, restoring the previous version\n' "$sha" >&2
touch "$release_dir/$sha.failed"
if [[ -n "$previous" ]]; then
  switch_release "$previous"
  start_app
else
  rm -- "$root/current"
  pm2 delete 42timer || true
  pm2 restart 42timer-preview
fi
check_app
exit 1
