#!/usr/bin/env bash
# Daily backup of the persistent Boite Mail data directory.
set -euo pipefail

BACKUP_DIR="/opt/boitemail/backups"
DATA_DIR="/opt/boitemail/data"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/boitemail-data-$STAMP.tar.gz"

mkdir -p "$BACKUP_DIR"
if [ ! -d "$DATA_DIR" ]; then
  exit 0
fi

tar -czf "$FILE" -C "$DATA_DIR" .
# Keep the last 14 days of backups.
find "$BACKUP_DIR" -name 'boitemail-data-*.tar.gz' -type f -mtime +14 -delete
echo "[$(date -Is)] backup created: $FILE" >> /var/log/boitemail-backup.log
