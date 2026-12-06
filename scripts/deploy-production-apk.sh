#!/usr/bin/env bash
# Place DPC APK for production web image, print checksum, rebuild web.
# Usage:
#   DPC_APK_DOWNLOAD_URL=https://... ./scripts/deploy-production-apk.sh
#   ./scripts/deploy-production-apk.sh /path/to/app.apk
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy-production-lib.sh
source "$SCRIPT_DIR/deploy-production-lib.sh"

ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mip_require_prod_env "$ROOT"

DEST_DIR="$ROOT/apps/merchant-web/public/dpc"
DEST_APK="$DEST_DIR/app.apk"
mkdir -p "$DEST_DIR"

SRC_ARG="${1:-}"
if [[ -n "$SRC_ARG" ]]; then
  if [[ ! -f "$SRC_ARG" ]]; then
    echo "APK not found: $SRC_ARG" >&2
    exit 1
  fi
  cp "$SRC_ARG" "$DEST_APK"
elif [[ -n "${DPC_APK_DOWNLOAD_URL:-}" ]]; then
  echo "Downloading APK from DPC_APK_DOWNLOAD_URL..."
  curl -fsSL "$DPC_APK_DOWNLOAD_URL" -o "$DEST_APK"
else
  # Allow URL from .env.production without exporting manually
  # shellcheck disable=SC1091
  set -a
  source "$ROOT/.env.production"
  set +a
  if [[ -z "${DPC_APK_DOWNLOAD_URL:-}" ]]; then
    echo "Provide APK path argument or set DPC_APK_DOWNLOAD_URL" >&2
    exit 1
  fi
  echo "Downloading APK from DPC_APK_DOWNLOAD_URL..."
  curl -fsSL "$DPC_APK_DOWNLOAD_URL" -o "$DEST_APK"
fi

if [[ ! -s "$DEST_APK" ]]; then
  echo "APK missing or empty: $DEST_APK" >&2
  exit 1
fi

CHECKSUM="$("$ROOT/scripts/dpc-apk-checksum.sh" "$DEST_APK")"
echo "DPC_PACKAGE_CHECKSUM=$CHECKSUM"
echo "Update DPC_PACKAGE_CHECKSUM in .env.production, then restart api if checksum changed:"
echo "  docker compose --env-file .env.production -f docker-compose.production.yml up -d api"

echo "Rebuilding web with new APK..."
mip_compose "$ROOT" up -d --build web

echo "APK deploy complete. Hosted at https://mb-pay.net/dpc/app.apk after Caddy is up."
