#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run as root (e.g. sudo bash $0)" >&2
  exit 1
fi

# 1. Create a 1 GB swapfile (helps on 1 GB RAM e2-micro during npm installs)
if [[ ! -f /swapfile ]]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
fi

# 2. Install prerequisites and Node.js 24 LTS (includes unflagged node:sqlite)
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y curl ca-certificates gnupg rsync

if ! command -v node >/dev/null 2>&1 || ! node -e "import('node:sqlite').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi

# 3. Create dedicated system user and directories
if ! id -u biegatak >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin biegatak
fi

mkdir -p /opt/biegatak /var/lib/biegatak
chown -R biegatak:biegatak /opt/biegatak /var/lib/biegatak

# 4. Install systemd unit
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "${SCRIPT_DIR}/biegatak-api.service" ]]; then
  install -m 0644 "${SCRIPT_DIR}/biegatak-api.service" /etc/systemd/system/biegatak-api.service
elif [[ -f /opt/biegatak/deploy/biegatak-api.service ]]; then
  install -m 0644 /opt/biegatak/deploy/biegatak-api.service /etc/systemd/system/biegatak-api.service
else
  cat <<'EOF' >/etc/systemd/system/biegatak-api.service
[Unit]
Description=Biegatak Telemetry & AI Coach API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=biegatak
Group=biegatak
WorkingDirectory=/opt/biegatak
EnvironmentFile=/opt/biegatak/.env
ExecStart=/usr/bin/node /opt/biegatak/dist-server/server/index.js
Restart=on-failure
RestartSec=5

NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/biegatak
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
fi

systemctl daemon-reload

echo ""
echo "Bootstrap complete! Node $(node -v) installed."
echo "Next steps:"
echo "  1. Create /opt/biegatak/.env (chmod 600, owned by biegatak:biegatak)."
echo "  2. Deploy the compiled server with deploy/deploy.sh from your machine."
echo "  3. Enable & start: sudo systemctl enable --now biegatak-api"
