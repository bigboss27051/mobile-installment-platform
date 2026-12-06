#!/usr/bin/env bash
# Shared helpers for production Droplet deploy scripts (D-098).
# shellcheck shell=bash

set -euo pipefail

mip_repo_root() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[1]}")/.." && pwd)"
  echo "$here"
}

mip_require_prod_env() {
  local root="$1"
  if [[ ! -f "$root/.env.production" ]]; then
    echo "Missing $root/.env.production — copy from .env.production.example" >&2
    exit 1
  fi
}

mip_compose() {
  local root="$1"
  shift
  docker compose --env-file "$root/.env.production" -f "$root/docker-compose.production.yml" "$@"
}
