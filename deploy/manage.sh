#!/bin/bash
set -euo pipefail
cd /opt/shuati/current/backend
set -a
source /etc/shuati/api.env
set +a
exec runuser -u shuati -- ../.venv/bin/python manage.py "$@"
