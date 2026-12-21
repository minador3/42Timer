#!/usr/bin/env bash
set -euo pipefail
umask 077

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
repository=minador3/42Timer
public_url=https://42timer.pagik.eu
process=42timer
release_dir="$root/releases"
env_file="$root/shared/production.env"

# An operator enables the cron job only after the approved port-4242 cutover.
[[ -f "$root/shared/deploy-enabled" ]] || exit 0
[[ -f "$env_file" && "$(stat -c %a "$env_file")" == 600 ]]
mkdir -p "$release_dir"
exec 9>"$root/deploy.lock"
flock -n 9 || exit 0

main_sha() {
  git ls-remote --exit-code "https://github.com/$repository.git" refs/heads/main | cut -f1
}

fetch() {
  curl --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --retry 2 --max-time 90 "$@"
}

work=$(mktemp -d "$release_dir/.incoming.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
pending="$root/shared/deploy-pending"

switch_release() {
  ln -s "$1" "$work/current"
  mv -Tf "$work/current" "$root/current"
}

check_endpoint() {
  local base=$1 expected=$2
  curl -fsS --max-time 3 "$base/api/health" | jq -e '.ok == true and .status == "alive"' >/dev/null &&
    curl -fsS --max-time 3 "$base/api/ready" |
      jq -e --arg sha "$expected" '.ok == true and .db == "connected" and .release == $sha' >/dev/null
}

check_app() {
  local expected=$1 host attempt
  host=$(vs-loopback-ip -4)
  for attempt in {1..15}; do
    if check_endpoint "http://$host:4242" "$expected" && check_endpoint "$public_url" "$expected" &&
      curl -fsS --max-time 3 -o /dev/null "$public_url/"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

restore_previous() {
  local previous_sha=$1 failed_sha=$2
  [[ "$previous_sha" =~ ^[0-9a-f]{40}$ && "$failed_sha" =~ ^[0-9a-f]{40}$ ]]
  [[ -d "$release_dir/$previous_sha" ]]
  printf '%s deployment failed for %s, restoring %s\n' "$(date -u +%FT%TZ)" "$failed_sha" "$previous_sha" >&2
  touch "$release_dir/$failed_sha.failed"
  switch_release "$release_dir/$previous_sha"
  pm2 restart "$process" 9>&- >/dev/null
  check_app "$previous_sha"
  [[ "$failed_sha" != "$previous_sha" ]]
  rm -rf -- "$release_dir/$failed_sha"
  rm -- "$pending"
}

if [[ -f "$pending" ]]; then
  read -r previous_sha failed_sha < "$pending"
  restore_previous "$previous_sha" "$failed_sha"
  exit 1
fi

sha=$(main_sha)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
release="$release_dir/$sha"
previous=$(readlink "$root/current")
[[ "$previous" == "$release_dir/"* && -d "$previous" ]]
[[ "$previous" != "$release" && ! -f "$release_dir/$sha.failed" ]] || exit 0
[[ "$(pm2 pid "$process" 9>&-)" =~ ^[1-9][0-9]*$ ]]

tag="zone-$sha"
status=$(fetch -o "$work/release.json" -w '%{http_code}' "https://api.github.com/repos/$repository/releases/tags/$tag")
[[ "$status" != 404 ]] || exit 0
[[ "$status" == 200 ]]
jq -e --arg tag "$tag" '.immutable == true and .draft == false and .prerelease == false and .tag_name == $tag' "$work/release.json" >/dev/null
tag_refs=$(git ls-remote "https://github.com/$repository.git" "refs/tags/$tag" "refs/tags/$tag^{}")
[[ "$(printf '%s\n' "$tag_refs" | tail -1 | cut -f1)" == "$sha" ]]

url="https://github.com/$repository/releases/download/$tag"
fetch --fail -o "$work/42timer.tar.gz.sha256" "$url/42timer.tar.gz.sha256"
fetch --fail -o "$work/42timer.tar.gz" "$url/42timer.tar.gz"
read -r checksum _ < "$work/42timer.tar.gz.sha256"
[[ "$checksum" =~ ^[0-9a-f]{64}$ ]]
printf '%s  %s\n' "$checksum" "$work/42timer.tar.gz" | sha256sum --check --status

mkdir "$work/app"
tar --no-same-owner --no-same-permissions -xzf "$work/42timer.tar.gz" -C "$work/app"
[[ "$(cat "$work/app/.release-sha")" == "$sha" ]]
test -f "$work/app/server.js"
test -f "$work/app/.next/BUILD_ID"
test -f "$work/app/scripts/migrate.mjs"

if [[ ! -d "$release" ]]; then
  mv -T "$work/app" "$release"
else
  [[ "$(cat "$release/.release-sha")" == "$sha" ]]
fi
[[ "$(main_sha)" == "$sha" ]] || exit 0
(unset DATABASE_URL DATABASE_SSL; node --env-file="$env_file" "$release/scripts/migrate.mjs")
[[ "$(main_sha)" == "$sha" ]] || exit 0

previous_sha=$(cat "$previous/.release-sha")
[[ "$previous_sha" =~ ^[0-9a-f]{40}$ && "$previous" == "$release_dir/$previous_sha" ]]
printf '%s %s\n' "$previous_sha" "$sha" > "$work/pending"
mv -T "$work/pending" "$pending"
switch_release "$release"
if pm2 restart "$process" 9>&- >/dev/null && check_app "$sha"; then
  touch "$release/.deployed"
  rm -- "$pending"
  printf '%s deployed %s\n' "$(date -u +%FT%TZ)" "$sha"

  # The running release takes one slot. Unverified candidates never count as rollback releases.
  while IFS= read -r old; do
    [[ "$old" =~ ^[0-9a-f]{40}$ && "$old" != "$sha" ]] || continue
    rm -rf -- "$release_dir/$old"
  done < <(find "$release_dir" -mindepth 2 -maxdepth 2 -type f -name .deployed -printf '%T@ %h\n' |
    sort -nr | while read -r timestamp directory; do
      old=${directory##*/}
      [[ "$old" =~ ^[0-9a-f]{40}$ && "$old" != "$sha" ]] && printf '%s\n' "$old"
    done | tail -n +3)
  exit 0
fi

restore_previous "$previous_sha" "$sha"
exit 1
