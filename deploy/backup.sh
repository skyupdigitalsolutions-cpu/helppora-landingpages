#!/usr/bin/env bash
# Backs up the whole Helppora database (bookings, leads, admin accounts, chats, notes, file details and any files kept
# in the database). Run it daily from cron (see README). Needs pg_dump: on Ubuntu, "sudo apt install postgresql-client".
# NOT included: files kept in Supabase Storage (copy those from the Supabase dashboard if you use it for uploads).
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE="${ENV_FILE:-server/.env}"
DATABASE_URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')}"
[ -n "$DATABASE_URL" ] || { echo "DATABASE_URL not found in $ENV_FILE" >&2; exit 1; }
DIR="${BACKUP_DIR:-$HOME/helppora-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
umask 077
mkdir -p "$DIR"
chmod 700 "$DIR"
FILE="$DIR/helppora-$(date +%Y-%m-%d_%H%M%S)-$$.dump"
TMP="$FILE.partial"
trap 'rm -f "$TMP"' EXIT              # a failed or interrupted backup leaves nothing behind, and never touches older backups
pg_dump "$DATABASE_URL" --format=custom --schema=public --no-owner --no-privileges --file="$TMP"
pg_restore --list "$TMP" > /dev/null  # proves the file can be read back
mv "$TMP" "$FILE"
find "$DIR" -name 'helppora-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1)). Older than $KEEP_DAYS days are removed."
