#!/usr/bin/env bash
# Full production deploy: optional APK → API+migrate → web.
# APK runs when argument path given or DPC_APK_DOWNLOAD_URL is set in env / .env.production.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

run_apk=0
apk_arg=()
if [[ $# -ge 1 ]]; then
  run_apk=1
  apk_arg=("$1")
else
  if [[ -n "${DPC_APK_DOWNLOAD_URL:-}" ]]; then
    run_apk=1
  elif [[ -f "$ROOT/.env.production" ]] && grep -qE '^DPC_APK_DOWNLOAD_URL=.+' "$ROOT/.env.production"; then
    run_apk=1
  fi
fi

if [[ "$run_apk" -eq 1 ]]; then
  "$SCRIPT_DIR/deploy-production-apk.sh" "${apk_arg[@]+"${apk_arg[@]}"}"
fi

"$SCRIPT_DIR/deploy-production-api.sh"
"$SCRIPT_DIR/deploy-production-web.sh"

echo "Production all-deploy complete."
