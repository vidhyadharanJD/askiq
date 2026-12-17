#!/usr/bin/env bash
# AskIQ - refresh AskIQ's Nginx file (e.g. after an update that changes upload limits).  As opc:  sudo bash 04_nginx_update.sh
# Only /etc/nginx/conf.d/askiq.conf is changed; if Nginx's test fails the old file is put back. Other sites are not touched.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo bash $0"; exit 1; }
BASE="${ASKIQ_BASE:-/u01/reactJS/askiq}"
NP=$(grep -E '^NGINX_PORT=' "$BASE/askiq.env" | cut -d= -f2); NP=${NP:-8089}
SRC_CONF="$BASE/app/nginx/askiq.conf"; CONF=/etc/nginx/conf.d/askiq.conf
[ -f "$SRC_CONF" ] || { echo "Not found: $SRC_CONF"; exit 1; }
[ -f "$CONF" ] && cp "$CONF" /etc/nginx/askiq.conf.previous
sed "s/__PORT__/$NP/g" "$SRC_CONF" > "$CONF"
if nginx -t; then systemctl reload nginx; echo "Nginx updated for AskIQ on port $NP."
else
  [ -f /etc/nginx/askiq.conf.previous ] && cp /etc/nginx/askiq.conf.previous "$CONF"
  echo "Nginx test failed - previous AskIQ file restored, nothing changed."; exit 1
fi
