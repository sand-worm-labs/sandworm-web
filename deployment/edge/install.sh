#!/usr/bin/env bash
# Sets up the front of a server, from nothing or again after a change here:
# Docker if it's missing, the proxy with the maintenance page, the status page
# and its monitors, and the firewall and SSH lockdown. Safe to run again.
#
#   install.sh root@<server> sandwormlab.xyz
#
# Needs SSH access by key, and sandworm-kuma.env in the repo root (git-ignored)
# with KUMA_USERNAME and KUMA_PASSWORD, the status page's login.
# DNS first, A records to the server: @, www, app, mcp, uptime.
set -euo pipefail

[ $# -eq 2 ] || { sed -n '2,11p' "$0"; exit 2; }
server="$1" domain="$2" dir=/opt/sandworm-edge
here="$(cd "$(dirname "$0")" && pwd)" root="$(cd "$(dirname "$0")/../.." && pwd)"
public="$root/apps/web/public"
remote() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$server" "$@"; }

set -a; . "$root/sandworm-kuma.env"; set +a
: "${KUMA_USERNAME:?set in sandworm-kuma.env}" "${KUMA_PASSWORD:?set in sandworm-kuma.env}"

echo "▶ Files"
files="$(mktemp -d)"; trap 'rm -rf "$files"' EXIT
mkdir -p "$files/srv/_down/fonts"
cp -r "$here"/{docker-compose.yml,caddy,lockdown.sh} "$files"
cp "$here/../coolify/down/down.html" "$files/srv"
cp "$public/img/server-error.png" "$files/srv/_down"
cp "$public"/fonts/{moderat/Moderat-Regular.woff2,moderat/Moderat-Medium.woff2,matrix-sans.otf} "$files/srv/_down/fonts"
echo "DOMAIN=$domain" > "$files/.env"
chmod -R a+rX "$files"
tar czf - -C "$files" . | remote "mkdir -p $dir && tar xzf - -C $dir --no-same-owner"

echo "▶ Proxy and status page"
remote "set -eu; cd $dir
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
docker network inspect sandworm-net >/dev/null 2>&1 || docker network create sandworm-net >/dev/null
docker compose run --rm --no-deps -T caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 || { echo 'invalid Caddyfile: nothing changed'; exit 1; }
docker compose up -d --wait
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile 2>/dev/null"

echo "▶ Status page's account and monitors"
logo="data:image/png;base64,$(base64 -w0 "$public/logo.png")"
{ KUMA_DOMAIN="$domain" KUMA_LOGO="$logo" jq -nr '"const CONFIG = \({user: env.KUMA_USERNAME, password: env.KUMA_PASSWORD, domain: env.KUMA_DOMAIN, logo: env.KUMA_LOGO} | tojson);"'
  cat "$here/kuma.js"; } | remote "cd $dir && docker compose exec -T -w /app kuma node -"

echo "▶ Lockdown"
remote "set -eu
systemctl stop sandworm-ports 2>/dev/null || true
install -m 755 $dir/lockdown.sh /usr/local/sbin/sandworm-ports
cat > /etc/systemd/system/sandworm-ports.service <<'UNIT'
[Unit]
Description=Keep Sandworm app ports off the internet
After=docker.service network-online.target
Wants=network-online.target
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/sandworm-ports
ExecStop=/usr/local/sbin/sandworm-ports stop
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload; systemctl enable -q --now sandworm-ports
# This login is by key (BatchMode), so passwords can go.
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/00-key-only.conf
sshd -t || { rm /etc/ssh/sshd_config.d/00-key-only.conf; exit 1; }
systemctl reload ssh"
remote true

echo "✅ https://uptime.$domain. The maintenance page shows when web or landing is down."
