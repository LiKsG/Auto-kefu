#!/usr/bin/env bash
# tools/vps-setup.sh — add kefu.example.com site to Caddy, reverse-proxy to 127.0.0.1:18899
# Run on the VPS (root):  bash vps-setup.sh
# Idempotent: safe to run twice. Backs up the Caddyfile before editing.

set -euo pipefail

DOMAIN="${KEFU_DOMAIN:-kefu.example.com}"
PORT="${KEFU_LOCAL_PORT:-18899}"
MARK_BEGIN="# >>> exampleai-kefu >>>"
MARK_END="# <<< exampleai-kefu <<<"

echo "== exampleai kefu setup: domain=$DOMAIN -> 127.0.0.1:$PORT"

have() { command -v "$1" >/dev/null 2>&1; }

find_conf() {
  local p="" ex=""
  if have systemctl; then
    ex="$(systemctl show caddy -p ExecStart --value 2>/dev/null || true)"
    if [ -n "$ex" ]; then
      p="$(printf '%s' "$ex" | grep -oE '(--config|-c)[= ]+"?[^ ;"]+"?' | head -n1 | sed -E 's/^(--config|-c)[= ]+"?//; s/"$//' || true)"
      if [ -n "$p" ] && [ -f "$p" ]; then printf '%s' "$p"; return 0; fi
      p="$(printf '%s' "$ex" | grep -oE '/[^ ;"]*Caddyfile[^ ;"]*' | head -n1 || true)"
      if [ -n "$p" ] && [ -f "$p" ]; then printf '%s' "$p"; return 0; fi
    fi
    if [ -f /etc/caddy/Caddyfile ]; then printf '%s' /etc/caddy/Caddyfile; return 0; fi
  fi
  for p in /etc/caddy/Caddyfile /opt/caddy/Caddyfile /root/Caddyfile /www/server/caddy/Caddyfile; do
    if [ -f "$p" ]; then printf '%s' "$p"; return 0; fi
  done
  printf '%s' ''
}

CONF="$(find_conf)"
if [ -z "$CONF" ]; then
  echo "ERROR: Caddyfile not found. Tell me where it lives (systemctl cat caddy / ps aux | grep caddy)." >&2
  exit 2
fi
echo "caddy config: $CONF"

if grep -qF "$MARK_BEGIN" "$CONF"; then
  echo "site block already present, skip edit"
else
  cp -a "$CONF" "$CONF.bak.$(date +%Y%m%d%H%M%S)"
  {
    printf '\n\n%s\n' "$MARK_BEGIN"
    printf '%s {\n' "$DOMAIN"
    printf '    encode zstd gzip\n'
    printf '    reverse_proxy 127.0.0.1:%s {\n' "$PORT"
    printf '        header_up X-Real-IP {remote_host}\n'
    printf '        header_up X-Forwarded-Proto {scheme}\n'
    printf '    }\n'
    printf '}\n'
    printf '%s\n' "$MARK_END"
  } >> "$CONF"
  echo "block appended"
fi

if have caddy; then
  caddy validate --config "$CONF" --adapter caddyfile 2>&1 | tail -n 5 || true
fi

reload_caddy() {
  if have systemctl && systemctl list-unit-files 2>/dev/null | grep -q '^caddy.service'; then
    systemctl reload caddy 2>/dev/null || systemctl restart caddy
  elif have caddy; then
    caddy reload --config "$CONF" --adapter caddyfile
  elif have docker && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx caddy; then
    docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
  else
    return 1
  fi
}

if reload_caddy; then
  echo "caddy reloaded"
else
  echo "WARN: could not reload caddy automatically — reload it manually" >&2
fi

sleep 1
echo "== local listener check (tunnel up?) =="
if have curl; then
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/" || true)"
  echo "http://127.0.0.1:$PORT/ -> ${code:-no-response}"
  [ "$code" = "200" ] || echo "NOTE: 200 expected only after the reverse tunnel from your PC is running."
else
  echo "curl not found, skip"
fi

echo "DONE. DNS must point $DOMAIN -> this server; then https://$DOMAIN/ should answer 200."
