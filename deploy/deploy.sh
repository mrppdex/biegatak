#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <PROJECT_ID> [--zone=us-east1-b] [--vm=biegatak-api] [--copy-db]" >&2
  exit 1
fi

PROJECT_ID="$1"
shift
ZONE="us-east1-b"
VM_NAME="biegatak-api"
COPY_DB="false"

for arg in "$@"; do
  case "$arg" in
    --zone=*) ZONE="${arg#*=}" ;;
    --vm=*) VM_NAME="${arg#*=}" ;;
    --copy-db) COPY_DB="true" ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

GCLOUD_BIN="$(command -v gcloud || true)"
if [[ -z "$GCLOUD_BIN" && -x /opt/homebrew/bin/gcloud ]]; then
  GCLOUD_BIN="/opt/homebrew/bin/gcloud"
fi
if [[ -z "$GCLOUD_BIN" ]]; then
  echo "gcloud CLI not found in PATH or /opt/homebrew/bin/gcloud" >&2
  exit 1
fi

if ! ssh-add -l >/dev/null 2>&1 && [[ -f "${HOME}/.ssh/google_compute_engine" ]]; then
  echo "Tip: Your SSH agent has no loaded keys. Run 'ssh-add --apple-use-keychain ~/.ssh/google_compute_engine' once to avoid passphrase prompts."
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "1. Building server..."
npm run build:server

TMP_STAGE="$(mktemp -d /tmp/biegatak-stage.XXXXXX)"
TMP_TAR="$(mktemp /tmp/biegatak-deploy.XXXXXX.tar.gz)"
trap 'rm -rf "$TMP_STAGE" "$TMP_TAR"' EXIT

cp -R dist-server package.json package-lock.json deploy "$TMP_STAGE/"

if [[ "$COPY_DB" == "true" ]]; then
  if [[ ! -f data/biegatak.db ]]; then
    echo "data/biegatak.db not found locally, skipping --copy-db." >&2
  else
    echo "2a. Creating consistent SQLite snapshot (VACUUM INTO)..."
    node -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync('data/biegatak.db', { readOnly: false }); db.exec(\"VACUUM INTO '\" + process.argv[1].replace(/'/g, \"''\") + \"'\"); db.close();" "$TMP_STAGE/biegatak.db.upload"
  fi
fi

echo "2. Packaging release bundle..."
tar -czf "$TMP_TAR" -C "$TMP_STAGE" .

echo "3. Uploading bundle to ${VM_NAME} (${ZONE}) via IAP..."
"$GCLOUD_BIN" compute scp "$TMP_TAR" "${VM_NAME}:/tmp/biegatak-deploy.tar.gz" \
  --project="$PROJECT_ID" \
  --zone="$ZONE" \
  --tunnel-through-iap

echo "4. Installing and restarting service on VM..."
"$GCLOUD_BIN" compute ssh "$VM_NAME" \
  --project="$PROJECT_ID" \
  --zone="$ZONE" \
  --tunnel-through-iap \
  --command="rm -rf /tmp/biegatak-release && mkdir -p /tmp/biegatak-release && tar -xzf /tmp/biegatak-deploy.tar.gz -C /tmp/biegatak-release && rm -f /tmp/biegatak-deploy.tar.gz && sudo bash /tmp/biegatak-release/deploy/remote-install.sh"

echo "Deploy complete!"
