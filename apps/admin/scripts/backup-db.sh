#!/bin/bash
# Daily Finuer database backup.
# Writes a local dump, uploads it to Cloudflare R2 (survives server loss),
# and deletes local dumps older than 7 days.
set -euo pipefail

APP=/home/ubuntu/fintech/apps/admin
OUT=/home/ubuntu/backups/finuer
STAMP=$(date -u +%Y%m%d-%H%M%S)
mkdir -p "$OUT"

URL=$(python3 - "$APP/.env" << 'PY'
import sys
text = open(sys.argv[1]).read().splitlines()
for line in text:
    if line.startswith("DATABASE_URL="):
        value = line.split("=", 1)[1].strip()
        if (value.startswith('"') and value.endswith('"')) or (value.startswith("'") and value.endswith("'")):
            value = value[1:-1]
        print(value)
        break
else:
    raise SystemExit("DATABASE_URL missing")
PY
)

DUMP="$OUT/finuer-$STAMP.dump"
pg_dump --dbname="$URL" -Fc -f "$DUMP"
echo "local dump $DUMP ($(wc -c < "$DUMP") bytes)"

cd "$APP"
node scripts/backup-db.mjs "$DUMP"

find "$OUT" -name 'finuer-*.dump' -mtime +7 -delete
echo "backup complete $STAMP"
