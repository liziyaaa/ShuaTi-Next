#!/bin/bash
set -euo pipefail
umask 077
dest=/var/backups/shuati
install -d -m 0700 "$dest"
backup="$dest/$(date -u +%Y%m%d-%H%M%S).dump.age"
pub=$(age-keygen -y /etc/shuati/backup.key)
runuser -u shuati -- pg_dump -Fc --no-acl --no-owner shuati | age -r "$pub" -o "$backup.part"
age -d -i /etc/shuati/backup.key "$backup.part" | pg_restore --list >/dev/null
mv "$backup.part" "$backup"
echo "Backup verified: $backup"
find "$dest" -name '*.dump.age' -type f -mtime +14 -delete
