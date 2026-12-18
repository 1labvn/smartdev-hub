#!/usr/bin/env bash
set -euo pipefail

# Backup SmartDev Hub config and data
BACKUP_DIR="/opt/smartdev/backups"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/smartdev-backup-$TIMESTAMP.tar.gz"

mkdir -p "$BACKUP_DIR"

echo "Creating backup: $BACKUP_FILE"
tar -czf "$BACKUP_FILE" \
    -C /opt/smartdev \
    hub/config \
    --ignore-failed-read 2>/dev/null

# Keep only last 10 backups
ls -t "$BACKUP_DIR"/smartdev-backup-*.tar.gz 2>/dev/null | tail -n +11 | xargs rm -f 2>/dev/null || true

echo "Backup created: $BACKUP_FILE"
echo "Size: $(du -h "$BACKUP_FILE" | cut -f1)"
