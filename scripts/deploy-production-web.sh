#!/usr/bin/env bash
# Rebuild/restart production Merchant Web (VITE_API_ORIGIN from compose/.env).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy-production-lib.sh
source "$SCRIPT_DIR/deploy-production-lib.sh"

ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mip_require_prod_env "$ROOT"

echo "Building and starting web..."
mip_compose "$ROOT" up -d --build web

echo "Web deploy complete."
