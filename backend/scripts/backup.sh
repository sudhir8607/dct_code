#!/usr/bin/env bash
# Phase 17.6 – daily database backup. Keeps the last 30 days (BACKUP_KEEP_DAYS to change).
# Run by hand:   bash backend/scripts/backup.sh
# Every night (crontab -e):   30 1 * * * bash /path/to/dct-app/backend/scripts/backup.sh >> /path/to/dct-app/backend/backups/backup.log 2>&1
# Restore one:   gunzip -c backups/engage-YYYY-MM-DD_HHMM.sql.gz | mysql -h HOST -u USER -p DATABASE
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
DIR="${BACKUP_DIR:-$(pwd)/backups}"
KEEP="${BACKUP_KEEP_DAYS:-30}"
mkdir -p "$DIR"
FILE="$DIR/engage-$(date +%Y-%m-%d_%H%M).sql.gz"
trap 'rm -f "$FILE.part"' ERR
export MYSQL_PWD="$MYSQL_PASSWORD"
# --single-transaction: a consistent copy without stopping the app
mysqldump ${MYSQLDUMP_EXTRA:---skip-ssl-verify-server-cert} --single-transaction --routines --triggers --no-tablespaces \
  -h "$MYSQL_HOST" -P "${MYSQL_PORT:-3306}" -u "$MYSQL_USER" "$MYSQL_DATABASE" | gzip > "$FILE.part"
mv "$FILE.part" "$FILE"
# a backup smaller than 1 KB means something went wrong
[ "$(wc -c < "$FILE")" -gt 1024 ] || { echo "Backup too small: $FILE" >&2; exit 1; }
find "$DIR" -name 'engage-*.sql.gz' -mtime +"$KEEP" -delete
echo "$(date '+%F %T') backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
