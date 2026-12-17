#!/bin/bash
set -euo pipefail
source /etc/shuati/web.env
dir="/etc/letsencrypt/live/$SHUATI_HOST"
install -d -m 0750 -g shuatiweb /etc/shuati/tls
for f in fullchain.pem privkey.pem; do
  install -m 0640 -g shuatiweb "$dir/$f" "/etc/shuati/tls/$f.new"
  mv "/etc/shuati/tls/$f.new" "/etc/shuati/tls/$f"
done
if systemctl is-active --quiet shuati-web; then systemctl restart shuati-web; fi
