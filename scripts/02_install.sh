#!/usr/bin/env bash
# AskIQ - step 2: install / upgrade.   bash 02_install.sh   (as the oracle user, not root)
# Safe to run again: code is replaced; askiq.env and the database are kept.
#   bash 02_install.sh --upgrade   no questions, no sudo (used by the automatic GitHub deploy). Updates tables first,
#                                  restarts, and puts the previous version back by itself if the health check fails.
set -euo pipefail
UPGRADE=0; [ "${1:-}" = "--upgrade" ] && UPGRADE=1
BASE="${ASKIQ_BASE:-/u01/reactJS/askiq}"
case "$BASE" in /u01/python*|/u01/reactJS/deliveriq*|/u01/reactJS/faceiq*|/u01/reactJS/attendiq*|/u01/reactJS/releaseiq*)
  echo "Refusing: that folder belongs to another application."; exit 1;; esac
SRC="$(cd "$(dirname "$0")/.." && pwd)"
ENVF="$BASE/askiq.env"
APP_PORT=7050

[ "$(id -u)" != 0 ] || { echo "Run as the oracle user, not root."; exit 1; }
[ -f "$SRC/server/src/index.js" ] || { echo "Run this from the askiq/scripts folder"; exit 1; }
case "$SRC/" in "$BASE"/*) echo "Keep the source OUTSIDE $BASE (e.g. /u01/reactJS/askiq-src)."; exit 1;; esac
for c in node npm pm2 curl; do command -v $c >/dev/null || { echo "$c is missing"; exit 1; }; done

if [ "$UPGRADE" = 1 ] && [ ! -f "$ENVF" ]; then
  echo "AskIQ is not installed yet on this server (no $ENVF)."
  echo "First install, once, as oracle:  sudo bash $SRC/scripts/01_mkdir.sh  then  bash $SRC/scripts/02_install.sh"
  echo "Nothing was changed."
  exit 0
fi
[ -w "$BASE/app" ] || { echo "Run 'sudo bash 01_mkdir.sh' first"; exit 1; }

# ---- build
if [ ! -d "$SRC/server/node_modules" ] || [ "$SRC/server/package-lock.json" -nt "$SRC/server/node_modules/.package-lock.json" ]; then
  echo "Installing server packages..."; (cd "$SRC/server" && npm ci --omit=dev --no-audit --no-fund)
fi
echo "Copying the application..."
rm -rf "$BASE/app.new" && mkdir -p "$BASE/app.new"
cp -r "$SRC/server" "$SRC/catalog" "$SRC/nginx" "$SRC/scripts" "$SRC/apex" "$SRC/docs" "$BASE/app.new/"
rm -rf "$BASE/app.new/server/test"
( cd "$SRC" && git rev-parse --short HEAD 2>/dev/null || echo zip ) > "$BASE/app.new/VERSION"

healthy() {
  for _ in $(seq 1 20); do
    sleep 2
    curl -fs -m 5 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null && { [ "$1" = app ] || curl -kfs -m 5 "https://127.0.0.1:$NP/api/health" >/dev/null; } && return 0
  done; return 1
}

# ---- settings added in later versions (appended once, existing values never changed)
if [ -f "$ENVF" ] && ! grep -q '^ASKIQ_ADMIN_KEY=' "$ENVF"; then
  printf '# --- Admin page key (added %s)\nASKIQ_ADMIN_KEY=%s\n' "$(date +%F)" "$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")" >> "$ENVF"
  echo "Added ASKIQ_ADMIN_KEY to $ENVF (see it with: grep ASKIQ_ADMIN_KEY $ENVF)"
fi

# ---- automatic upgrade
if [ "$UPGRADE" = 1 ]; then
  set -a; . "$ENVF"; set +a
  NP=${NGINX_PORT:-8089}
  echo "Updating database objects (adds only what is missing)..."
  ( cd "$BASE/app.new/server" && node scripts/setup.js ddl ) || { echo "Database step failed - live app NOT changed."; rm -rf "$BASE/app.new"; exit 1; }
  OLDV=$(cat "$BASE/app/VERSION" 2>/dev/null || echo previous)
  if [ -d "$BASE/app/server" ]; then
    rm -rf "$BASE/app.old"; mv "$BASE/app" "$BASE/app.old"
  else
    # an earlier deploy was interrupted between the two moves: keep app.old (last good copy) for rollback
    echo "Live app folder was missing (interrupted deploy) - installing the new version; previous copy kept in app.old"
    rm -rf "$BASE/app"; OLDV=$(cat "$BASE/app.old/VERSION" 2>/dev/null || echo previous)
  fi
  mv "$BASE/app.new" "$BASE/app"
  pm2 startOrRestart "$BASE/app/scripts/ecosystem.config.js" --update-env
  if healthy all; then
    pm2 save >/dev/null; echo "DEPLOYED version $(cat "$BASE/app/VERSION") (was $OLDV). Health OK on :$APP_PORT and :$NP"
    if ! grep -q 'api/admin/import' /etc/nginx/conf.d/askiq.conf 2>/dev/null; then
      echo "::warning::Nginx config is older than this version (CSV upload limit). Once, as opc: sudo bash $SRC/scripts/04_nginx_update.sh"
    fi
    exit 0
  fi
  echo "Health check FAILED - recent errors:"; pm2 logs askiq --err --lines 40 --nostream 2>/dev/null || true
  echo "Rolling back to $OLDV ..."
  [ -d "$BASE/app.old/server" ] || { echo "No previous copy to roll back to - check: pm2 logs askiq"; exit 1; }
  rm -rf "$BASE/app.failed"; mv "$BASE/app" "$BASE/app.failed"; mv "$BASE/app.old" "$BASE/app"
  pm2 startOrRestart "$BASE/app/scripts/ecosystem.config.js" --update-env
  if healthy all; then echo "ROLLED BACK - $OLDV is running again. The failed version is in $BASE/app.failed"; else echo "ROLLBACK ALSO UNHEALTHY - check: pm2 logs askiq"; fi
  exit 1
fi

# ---- first install: questions (asked once)
NEW_ENV=0
if [ ! -f "$ENVF" ]; then
  echo; echo "=== Database: Autonomous Database OCTANE (with wallet) ==="
  DEFW=/u01/reactJS/Wallet_OCTANE.zip; [ -f "$DEFW" ] || DEFW=/home/oracle/Wallet_OCTANE.zip
  read -rp "Wallet zip on this server [$DEFW]: " WZIP; WZIP=${WZIP:-$DEFW}
  [ -f "$WZIP" ] || { echo "Wallet zip not found: $WZIP"; exit 1; }
  W="$BASE/wallet"; rm -rf "$W"; mkdir -p "$W"; unzip -q -o "$WZIP" -d "$W"; chmod 700 "$W"; chmod 600 "$W"/*
  [ -f "$W/tnsnames.ora" ] && [ -f "$W/ewallet.pem" ] || { echo "This zip is not an Autonomous Database wallet"; exit 1; }
  read -rp "Service [octane_tp]: " DBSVC; DBSVC=${DBSVC:-octane_tp}
  grep -qi "^$DBSVC " "$W/tnsnames.ora" || { echo "Service $DBSVC is not in this wallet. It has:"; grep -oE '^[a-zA-Z0-9_]+' "$W/tnsnames.ora"; exit 1; }
  read -rsp "Wallet password: " WALPW; echo
  while :; do
    read -rsp "NEW password for the database user ASKIQ (12-30 letters and numbers, with a capital letter): " DBPW; echo
    if [[ "$DBPW" =~ ^[A-Za-z][A-Za-z0-9_#-]{11,29}$ && "$DBPW" =~ [A-Z] && "$DBPW" =~ [a-z] && "$DBPW" =~ [0-9] ]]; then break; fi
    echo "  Please use 12-30 characters, start with a letter, with a capital, a small letter and a number. Allowed signs: _ # -"
  done
  read -rp "Public IP address or name people will open [140.245.203.251]: " PUB; PUB=${PUB:-140.245.203.251}
  q() { printf "'%s'" "${1//\'/\'\\\'\'}"; }
  rnd() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }
  umask 077
  cat > "$ENVF" <<EOT
NODE_ENV=production
PORT=$APP_PORT
HOST=127.0.0.1
TZ=Asia/Kolkata
NGINX_PORT=8089
PUBLIC_HOST=$PUB
# --- AskIQ's own schema (audit log + sample tables) on OCTANE
DB_USER=askiq
DB_PASSWORD=$(q "$DBPW")
DB_CONNECT_STRING=$DBSVC
DB_CONFIG_DIR=$W
DB_WALLET_PASSWORD=$(q "$WALPW")
# --- where questions are answered from: READ-ONLY user (today the sample tables in ASKIQ)
DATA_DB_USER=askiq_ro
DATA_DB_PASSWORD=Ro$(rnd 10)Q7
DATA_SCHEMA=ASKIQ
ASKIQ_CATALOG=$BASE/app/catalog/demo.json
# --- AI model: ollama (free, on this server) or claude (set ANTHROPIC_API_KEY)
LLM_PROVIDER=ollama
LLM_URL=http://127.0.0.1:11434
LLM_MODEL=qwen2.5-coder:7b
CLAUDE_MODEL=claude-sonnet-5-5
ANTHROPIC_API_KEY=
# --- security
ASKIQ_APEX_SECRET=$(rnd 32)
ASKIQ_TEST_KEY=$(rnd 12)
ASKIQ_ADMIN_KEY=$(rnd 16)
ASKIQ_ALLOWED_ORIGINS=
EOT
  umask 022; NEW_ENV=1
fi
set -a; . "$ENVF"; set +a
NP=${NGINX_PORT:-8089}

line=$(grep -i "^${DB_CONNECT_STRING} " "$DB_CONFIG_DIR/tnsnames.ora" | head -1)
DBH=$(grep -oiE 'host *= *[^)]+' <<<"$line" | head -1 | sed 's/.*= *//'); DBP=$(grep -oiE 'port *= *[0-9]+' <<<"$line" | head -1 | grep -oE '[0-9]+')
timeout 8 bash -c "</dev/tcp/$DBH/$DBP" 2>/dev/null || { echo "Cannot reach the database $DBH:$DBP. Check the database's Access Control List."; [ "$NEW_ENV" = 1 ] && rm -f "$ENVF"; exit 1; }
echo "Database reachable."

cd "$BASE/app.new/server"
if [ "$NEW_ENV" = 1 ]; then
  echo; echo "=== Creating database users ASKIQ and ASKIQ_RO (read-only) ==="
  node scripts/setup.js create-users || { rm -f "$ENVF"; echo "Failed. Fix the error above and run this again."; exit 1; }
fi
echo; echo "=== Tables and sample data (first time: about a minute) ==="
node scripts/setup.js ddl && node scripts/setup.js check || { echo "Could not prepare the database - see the error above."; exit 1; }
cd "$BASE"
rm -rf app.old; [ -d app/server ] && mv app app.old || rm -rf app; mv app.new app

if [ "${LLM_PROVIDER:-ollama}" = ollama ]; then
  if curl -fs -m 5 "${LLM_URL}/api/tags" | grep -q "\"${LLM_MODEL}\""; then echo "Ollama model ${LLM_MODEL} is ready."
  else echo "NOTE: Ollama model ${LLM_MODEL} not found at ${LLM_URL}. Pull it with:  ollama pull ${LLM_MODEL}"; fi
fi

pm2 delete askiq >/dev/null 2>&1 || true
pm2 start "$BASE/app/scripts/ecosystem.config.js"; pm2 save >/dev/null
healthy app || { echo "The app did not start:"; pm2 logs askiq --lines 40 --nostream; exit 1; }

# ---- HTTPS certificate (self-signed for now: the browser shows a warning once per device)
echo; echo "=== HTTPS and Nginx (needs sudo) ==="
if ! sudo test -f /etc/nginx/ssl/askiq/askiq.crt; then
  if [[ "$PUBLIC_HOST" =~ ^[0-9.]+$ ]]; then SAN="IP:$PUBLIC_HOST"; else SAN="DNS:$PUBLIC_HOST"; fi
  sudo mkdir -p /etc/nginx/ssl/askiq
  sudo openssl req -x509 -newkey rsa:2048 -nodes -days 397 -subj "/CN=$PUBLIC_HOST" -addext "subjectAltName=$SAN" \
    -keyout /etc/nginx/ssl/askiq/askiq.key -out /etc/nginx/ssl/askiq/askiq.crt 2>/dev/null
  sudo chmod 600 /etc/nginx/ssl/askiq/askiq.key
  command -v restorecon >/dev/null && sudo restorecon -R /etc/nginx/ssl/askiq || true
fi
CONF=/etc/nginx/conf.d/askiq.conf
if ss -ltn | grep -q ":$NP " && [ ! -f $CONF ]; then echo "Port $NP is already used by another program. Change NGINX_PORT in $ENVF and run again."; exit 1; fi
[ -f $CONF ] && sudo cp $CONF /etc/nginx/askiq.conf.previous
sed "s/__PORT__/$NP/g" "$BASE/app/nginx/askiq.conf" | sudo tee $CONF >/dev/null
if command -v semanage >/dev/null 2>&1; then sudo semanage port -a -t http_port_t -p tcp "$NP" 2>/dev/null || sudo semanage port -m -t http_port_t -p tcp "$NP" 2>/dev/null || true; fi
if systemctl is-active --quiet firewalld; then sudo firewall-cmd --permanent --add-port="$NP"/tcp >/dev/null && sudo firewall-cmd --reload >/dev/null; fi
if sudo nginx -t 2>/tmp/askiq_nginx.log; then sudo systemctl reload nginx
else
  cat /tmp/askiq_nginx.log
  if sudo test -f /etc/nginx/askiq.conf.previous; then sudo cp /etc/nginx/askiq.conf.previous $CONF; else sudo rm -f $CONF; fi
  echo "Nginx test failed - AskIQ's file was taken back, your other sites are not affected. Send the error above."; exit 1
fi
if healthy all; then
  echo
  echo "AskIQ is running:   https://$PUBLIC_HOST:$NP/      (test page - accept the certificate warning once)"
  echo "Test key:           grep ASKIQ_TEST_KEY $ENVF"
  echo "Admin page:         https://$PUBLIC_HOST:$NP/admin.html   key: grep ASKIQ_ADMIN_KEY $ENVF"
  echo "APEX secret:        grep ASKIQ_APEX_SECRET $ENVF      (for apex/askiq_apex.sql)"
  echo "If it does not open from your laptop, open TCP $NP in the OCI security list."
  echo "Logs: pm2 logs askiq     Status: pm2 status"
else echo "Not responding through Nginx yet. Check: pm2 logs askiq --lines 50"; exit 1; fi
