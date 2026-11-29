#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run as root (e.g. sudo bash $0)" >&2
  exit 1
fi

RELEASE_DIR="/tmp/biegatak-release"
if [[ ! -d "${RELEASE_DIR}" ]]; then
  echo "Missing release directory: ${RELEASE_DIR}" >&2
  exit 1
fi

NPM_CACHE_DIR="$(mktemp -d /tmp/biegatak-npm.XXXXXX)"
cleanup() {
  rm -rf "${NPM_CACHE_DIR}" "${RELEASE_DIR}"
}
trap cleanup EXIT

# 1. Ensure system user and directories exist
if ! id -u biegatak >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin biegatak
fi

mkdir -p /opt/biegatak /var/lib/biegatak
chown biegatak:biegatak /opt/biegatak /var/lib/biegatak

# 2. Optional initial SQLite DB seed (only when target DB doesn't exist yet)
if [[ -f "${RELEASE_DIR}/biegatak.db.upload" ]]; then
  if [[ ! -f /var/lib/biegatak/biegatak.db ]]; then
    mv "${RELEASE_DIR}/biegatak.db.upload" /var/lib/biegatak/biegatak.db
    chown biegatak:biegatak /var/lib/biegatak/biegatak.db
    chmod 600 /var/lib/biegatak/biegatak.db
    echo "Initial biegatak.db installed into /var/lib/biegatak/biegatak.db"
  else
    rm -f "${RELEASE_DIR}/biegatak.db.upload"
    echo "Remote /var/lib/biegatak/biegatak.db already exists; preserving existing database."
  fi
fi

# 3. Cleanly replace app artifacts without touching /opt/biegatak/.env
rm -rf /opt/biegatak/dist-server /opt/biegatak/deploy
cp -a "${RELEASE_DIR}/dist-server" /opt/biegatak/dist-server
cp -a "${RELEASE_DIR}/package.json" /opt/biegatak/package.json
cp -a "${RELEASE_DIR}/package-lock.json" /opt/biegatak/package-lock.json
cp -a "${RELEASE_DIR}/deploy" /opt/biegatak/deploy
chown -R biegatak:biegatak /opt/biegatak/dist-server /opt/biegatak/package.json /opt/biegatak/package-lock.json /opt/biegatak/deploy

# 4. Install production dependencies using a writable temp npm cache
chown biegatak:biegatak "${NPM_CACHE_DIR}"
sudo -u biegatak env HOME="${NPM_CACHE_DIR}" npm_config_cache="${NPM_CACHE_DIR}" bash -c 'cd /opt/biegatak && npm ci --omit=dev --no-audit --no-fund'

# 5. Install and reload systemd unit
install -m 0644 /opt/biegatak/deploy/biegatak-api.service /etc/systemd/system/biegatak-api.service
systemctl daemon-reload

# 6. Verify .env exists before starting service
if [[ ! -f /opt/biegatak/.env ]]; then
  echo "" >&2
  echo "ERROR: /opt/biegatak/.env is missing!" >&2
  echo "Create /opt/biegatak/.env (chmod 600, owned by biegatak:biegatak) with NODE_ENV=production, BIEGATAK_API_TOKEN, etc., then run:" >&2
  echo "  sudo systemctl enable --now biegatak-api" >&2
  exit 1
fi

# 7. Restart service and verify local health check
systemctl enable biegatak-api
systemctl restart biegatak-api
sleep 2

if ! curl -fsS http://127.0.0.1:3001/healthz; then
  echo "" >&2
  echo "Health check failed! Recent service logs:" >&2
  journalctl -u biegatak-api -n 30 --no-pager >&2 || true
  exit 1
fi
echo ""
