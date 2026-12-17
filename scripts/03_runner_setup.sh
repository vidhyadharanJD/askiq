#!/usr/bin/env bash
# AskIQ - step 3 (once): connect this server to GitHub for automatic deploys.
# Run as the oracle user (NOT root):   bash 03_runner_setup.sh
# Token: GitHub -> vidhyadharanJD/askiq -> Settings -> Actions -> Runners -> New self-hosted runner (Linux)
#   -> copy the value after "--token" in the "Configure" box (valid for 1 hour). Never paste it in chat.
# The runner connects OUT to GitHub over HTTPS (no new port is opened). Kept alive by pm2 (survives reboots).
# Separate from DeliverIQ's runner (/u01/reactJS/actions-runner, pm2 "gh-runner") - that one is not touched.
set -euo pipefail
REPO_URL="https://github.com/vidhyadharanJD/askiq"
RDIR="${RUNNER_DIR:-/u01/reactJS/actions-runner-askiq}"
PM2_NAME="gh-runner-askiq"
case "$RDIR" in /u01/python|/u01/python/*|/u01/reactJS/actions-runner) echo "Refusing to use $RDIR"; exit 1;; esac
[ "$(id -u)" != "0" ] || { echo "Run as the oracle user, not root."; exit 1; }
command -v pm2 >/dev/null || { echo "pm2 missing"; exit 1; }
command -v git >/dev/null || { echo "git missing: sudo dnf -y install git"; exit 1; }

if [ -f "$RDIR/.runner" ]; then
  echo "A runner is already configured in $RDIR."
  pm2 describe "$PM2_NAME" >/dev/null 2>&1 || { (cd "$RDIR" && pm2 start ./run.sh --name "$PM2_NAME" --interpreter bash) && pm2 save; }
  pm2 status "$PM2_NAME"; exit 0
fi

read -rsp "Paste the runner token from GitHub (hidden): " TOKEN; echo
[ -n "$TOKEN" ] || { echo "No token given."; exit 1; }

VER=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | grep -oE '"tag_name": *"v[0-9.]+"' | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' || true)
[ -n "$VER" ] || { echo "Could not read the latest runner version from GitHub. Check internet access from this server."; exit 1; }
ARCH=x64; [ "$(uname -m)" = "aarch64" ] && ARCH=arm64
echo "Downloading GitHub Actions runner $VER ($ARCH) into $RDIR ..."
mkdir -p "$RDIR" && cd "$RDIR"
curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-linux-${ARCH}-${VER}.tar.gz"
tar xzf runner.tgz && rm -f runner.tgz

echo "Installing the runner's system libraries (needs sudo once; skipped if not allowed)..."
sudo -n ./bin/installdependencies.sh >/tmp/runner_deps_askiq.log 2>&1 || echo "  (skipped - DeliverIQ's runner already installed them on this server)"

./config.sh --unattended --url "$REPO_URL" --token "$TOKEN" \
  --name "$(hostname -s)-askiq" --labels askiq --work _work --replace

pm2 start ./run.sh --name "$PM2_NAME" --interpreter bash
pm2 save >/dev/null
sleep 5
pm2 status "$PM2_NAME"
echo
echo "Done. On GitHub: askiq -> Settings -> Actions -> Runners should show '$(hostname -s)-askiq' as Idle (green)."
echo "Logs: pm2 logs $PM2_NAME"
