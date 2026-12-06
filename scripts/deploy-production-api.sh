#!/usr/bin/env bash
# Rebuild/restart production API and run Prisma migrate deploy.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy-production-lib.sh
source "$SCRIPT_DIR/deploy-production-lib.sh"

ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mip_require_prod_env "$ROOT"

echo "Building and starting api..."
mip_compose "$ROOT" up -d --build api

echo "Running migrations..."
mip_compose "$ROOT" --profile migrate run --rm migrate

echo "API deploy complete."
