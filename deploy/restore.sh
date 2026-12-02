#!/usr/bin/env bash
# Restores a backup made by backup.sh. THIS REPLACES the current data in the database with the backup's data.
# Usage: deploy/restore.sh /path/to/helppora-2026-11-26_030000.dump
set -euo pipefail
cd "$(dirname "$0")/.."
FILE="${1:-}"; [ -f "$FILE" ] || { echo "Usage: deploy/restore.sh <backup file>" >&2; exit 1; }
ENV_FILE="${ENV_FILE:-server/.env}"
DATABASE_URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')}"
[ -n "$DATABASE_URL" ] || { echo "DATABASE_URL not found in $ENV_FILE" >&2; exit 1; }
if [ "${ASSUME_YES:-}" != "1" ]; then
  echo "This will REPLACE the data in the database with the contents of $FILE."
  read -r -p "Type yes to continue: " ANSWER; [ "$ANSWER" = "yes" ] || { echo "Cancelled."; exit 1; }
fi
pg_restore --clean --if-exists --no-owner --no-privileges --schema=public --dbname="$DATABASE_URL" "$FILE"
echo "Restore finished. Restart the server (so every admin must sign in again): sudo systemctl restart helppora"
