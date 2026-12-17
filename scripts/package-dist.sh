#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: bash scripts/package-dist.sh <archive-path>" >&2
  exit 2
fi

archive=$1
if [[ ! -d dist ]]; then
  echo "dist/ does not exist; run npm run build first" >&2
  exit 1
fi

rm -f "$archive"
find dist -exec touch -h -t 198001010000 {} +
LC_ALL=C find dist -type f ! -name '*.map' -print0 \
  | LC_ALL=C sort -z \
  | xargs -0 zip -X -q "$archive"
