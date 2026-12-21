#!/bin/bash
# 42Timer Mac agent: clocks you in/out automatically when this Mac joins or
# leaves the campus network. Detection uses the MAC address of the default
# router (no Location Services permission needed, unlike reading the Wi-Fi name).
#
#   ./42timer-agent.sh install       set up URL, token, campus network and start the agent
#   ./42timer-agent.sh add-network   remember the network you are on now as campus
#   ./42timer-agent.sh status        show config, current network and agent state
#   ./42timer-agent.sh logs          follow the agent log
#   ./42timer-agent.sh uninstall     stop the agent and remove its files
#   ./42timer-agent.sh run           one check (what launchd runs every minute)

set -u

LABEL="com.42timer.agent"
SUPPORT_DIR="$HOME/Library/Application Support/42Timer"
INSTALLED_SCRIPT="$SUPPORT_DIR/42timer-agent.sh"
CONFIG_FILE="$SUPPORT_DIR/agent.conf"
STATE_FILE="$SUPPORT_DIR/agent.state"
LOG_FILE="$HOME/Library/Logs/42timer-agent.log"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
KEYCHAIN_SERVICE="42timer-agent"
KEYCHAIN_ACCOUNT="webhook-token"

# Defaults, overridable in agent.conf
APP_URL=""
CAMPUS_ROUTER_MACS=""      # comma-separated, lowercase, zero-padded
LEAVE_GRACE_SECONDS=300    # how long off-network before clocking out
NOTIFY=1                   # macOS notification on arrive/leave

STATE="off"                # on | off
LAST_SEEN=0                # epoch seconds of last check that saw campus

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG_FILE"
}

load_config() {
  # shellcheck disable=SC1090
  [ -f "$CONFIG_FILE" ] && . "$CONFIG_FILE"
  # shellcheck disable=SC1090
  [ -f "$STATE_FILE" ] && . "$STATE_FILE"
  return 0
}

save_config() {
  mkdir -p "$SUPPORT_DIR"
  cat > "$CONFIG_FILE" <<EOF
APP_URL="$APP_URL"
CAMPUS_ROUTER_MACS="$CAMPUS_ROUTER_MACS"
LEAVE_GRACE_SECONDS=$LEAVE_GRACE_SECONDS
NOTIFY=$NOTIFY
EOF
  chmod 600 "$CONFIG_FILE"
}

save_state() {
  printf 'STATE=%s\nLAST_SEEN=%s\n' "$STATE" "$LAST_SEEN" > "$STATE_FILE"
}

get_token() {
  security find-generic-password -s "$KEYCHAIN_SERVICE" -a "$KEYCHAIN_ACCOUNT" -w 2>/dev/null
}

# Normalize "e6:f3:8:e8:8a:a5" -> "e6:f3:08:e8:8a:a5"
normalize_mac() {
  local IFS=':' out="" part
  for part in $1; do
    out="$out:$(printf '%02x' "0x$part" 2>/dev/null)"
  done
  printf '%s' "${out#:}" | tr 'A-F' 'a-f'
}

# MAC of the default router on a physical interface (ignores VPN tunnels).
current_router_mac() {
  local gw raw
  gw=$(netstat -rn -f inet 2>/dev/null | awk '$1=="default" && $4 ~ /^en/ {print $2; exit}')
  case "$gw" in
    ''|link*) return 1 ;;
  esac
  raw=$(arp -n "$gw" 2>/dev/null | awk '{print $4}')
  if [ -z "$raw" ] || [ "$raw" = "(incomplete)" ]; then
    ping -c 1 -t 1 "$gw" >/dev/null 2>&1
    raw=$(arp -n "$gw" 2>/dev/null | awk '{print $4}')
  fi
  case "$raw" in
    *:*:*:*:*:*) normalize_mac "$raw" ;;
    *) return 1 ;;
  esac
}

on_campus() {
  local mac
  mac=$(current_router_mac) || return 1
  case ",$CAMPUS_ROUTER_MACS," in
    *",$mac,"*) return 0 ;;
  esac
  return 1
}

notify() {
  [ "$NOTIFY" = "1" ] || return 0
  osascript -e "display notification \"$1\" with title \"42Timer\"" >/dev/null 2>&1
}

# post_webhook <arrive|leave> [iso-timestamp]
post_webhook() {
  local action="$1" at="${2:-}" token body code
  token=$(get_token)
  if [ -z "$token" ] || [ -z "$APP_URL" ]; then
    log "ERROR missing APP_URL or token; run: $INSTALLED_SCRIPT install"
    return 1
  fi
  if [ -n "$at" ]; then
    body="{\"trigger\":\"mac_agent\",\"at\":\"$at\"}"
  else
    body='{"trigger":"mac_agent"}'
  fi
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 \
    -X POST "$APP_URL/api/webhook/$action" \
    -H "Authorization: Bearer $token" \
    -H 'Content-Type: application/json' \
    --data "$body" 2>>"$LOG_FILE")
  if [ "$code" = "200" ]; then
    log "$action ok${at:+ (at $at)}"
    return 0
  fi
  log "$action failed: HTTP ${code:-none}"
  return 1
}

cmd_run() {
  load_config
  [ -n "$CAMPUS_ROUTER_MACS" ] || exit 0
  local now
  now=$(date +%s)

  if on_campus; then
    LAST_SEEN=$now
    if [ "$STATE" != "on" ] && post_webhook arrive; then
      STATE="on"
      notify "On campus: timer started"
    fi
    save_state
    return
  fi

  if [ "$STATE" = "on" ] && [ $((now - LAST_SEEN)) -ge "$LEAVE_GRACE_SECONDS" ]; then
    # Clock out at the last moment campus was seen, not now: covers sleep/lid-close.
    local at
    at=$(date -u -r "$LAST_SEEN" '+%Y-%m-%dT%H:%M:%SZ')
    if post_webhook leave "$at"; then
      STATE="off"
      notify "Left campus: timer stopped"
      save_state
    fi
  fi
}

write_plist() {
  mkdir -p "$(dirname "$PLIST")"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$INSTALLED_SCRIPT</string>
    <string>run</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>60</integer>
  <key>WatchPaths</key>
  <array><string>/var/run/resolv.conf</string></array>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardErrorPath</key><string>$LOG_FILE</string>
</dict>
</plist>
EOF
}

add_current_network() {
  local mac
  if ! mac=$(current_router_mac); then
    echo "Could not detect the router. Are you connected to Wi-Fi or Ethernet?"
    return 1
  fi
  case ",$CAMPUS_ROUTER_MACS," in
    *",$mac,"*) echo "Network $mac is already marked as campus."; return 0 ;;
  esac
  CAMPUS_ROUTER_MACS="${CAMPUS_ROUTER_MACS:+$CAMPUS_ROUTER_MACS,}$mac"
  save_config
  echo "Added campus network (router $mac)."
}

cmd_install() {
  load_config
  mkdir -p "$SUPPORT_DIR" "$(dirname "$LOG_FILE")"

  echo "42Timer Mac agent setup"
  echo "Copy the URL and token from the app: Settings -> iPhone Shortcuts Webhooks."
  echo
  read -r -p "App URL [${APP_URL:-https://your-app.up.railway.app}]: " input
  APP_URL="${input:-$APP_URL}"
  APP_URL="${APP_URL%/}"
  if [ -z "$APP_URL" ]; then echo "App URL is required."; exit 1; fi

  local token existing
  existing=$(get_token)
  read -r -s -p "Webhook token (Bearer value)${existing:+ [keep saved]}: " token; echo
  token="${token#Bearer }"
  token="$(printf '%s' "$token" | tr -d '[:space:]')"
  if [ -n "$token" ]; then
    if ! printf '%s' "$token" | grep -Eqi '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; then
      echo "That does not look like a webhook token (expected a UUID)."; exit 1
    fi
    security add-generic-password -U -s "$KEYCHAIN_SERVICE" -a "$KEYCHAIN_ACCOUNT" -w "$token" \
      || { echo "Could not save token to Keychain."; exit 1; }
  elif [ -z "$existing" ]; then
    echo "Token is required."; exit 1
  fi

  echo
  read -r -p "Are you connected to the campus network right now? [y/N]: " yn
  case "$yn" in
    [yY]*) add_current_network ;;
    *) echo "OK. When you are on campus, run: \"$INSTALLED_SCRIPT\" add-network" ;;
  esac

  save_config
  # Copy outside ~/Desktop / ~/Documents: launchd agents are blocked there by privacy controls.
  if [ "$(cd "$(dirname "$0")" && pwd)/$(basename "$0")" != "$INSTALLED_SCRIPT" ]; then
    cp "$0" "$INSTALLED_SCRIPT"
  fi
  chmod 755 "$INSTALLED_SCRIPT"
  write_plist

  launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
  launchctl bootstrap "gui/$(id -u)" "$PLIST" || { echo "launchctl failed to load the agent."; exit 1; }

  log "agent installed (url=$APP_URL, networks=$CAMPUS_ROUTER_MACS)"
  echo
  echo "Installed. The agent checks the network every minute and on every network change."
  echo "Manage it with: \"$INSTALLED_SCRIPT\" status | add-network | logs | uninstall"
}

cmd_status() {
  load_config
  local mac
  mac=$(current_router_mac) || mac="(not detected)"
  echo "App URL:          ${APP_URL:-(not set)}"
  echo "Token in Keychain: $([ -n "$(get_token)" ] && echo yes || echo no)"
  echo "Campus routers:   ${CAMPUS_ROUTER_MACS:-(none)}"
  echo "Current router:   $mac"
  echo "On campus now:    $(on_campus && echo yes || echo no)"
  echo "Agent state:      $STATE$([ "$LAST_SEEN" -gt 0 ] && echo ", last on campus $(date -r "$LAST_SEEN" '+%Y-%m-%d %H:%M')")"
  echo "launchd:          $(launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && echo loaded || echo not loaded)"
  echo "Log:              $LOG_FILE"
}

cmd_uninstall() {
  launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
  rm -f "$PLIST" "$CONFIG_FILE" "$STATE_FILE" "$INSTALLED_SCRIPT"
  rmdir "$SUPPORT_DIR" 2>/dev/null
  security delete-generic-password -s "$KEYCHAIN_SERVICE" -a "$KEYCHAIN_ACCOUNT" >/dev/null 2>&1
  echo "42Timer agent removed. (Log kept at $LOG_FILE)"
}

case "${1:-}" in
  run) cmd_run ;;
  install) cmd_install ;;
  add-network) load_config; add_current_network ;;
  status) cmd_status ;;
  logs) touch "$LOG_FILE"; tail -f "$LOG_FILE" ;;
  uninstall) cmd_uninstall ;;
  *) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
