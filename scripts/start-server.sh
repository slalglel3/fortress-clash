#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -d dist ]; then
  echo "Building client bundle (dist/) so PC browsers can also join..."
  npm run build
fi
exec npx tsx server/index.ts
