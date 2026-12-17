#!/bin/bash
set -euo pipefail
if [[ ${1:-} != --stage ]]; then
  set -a
  source /etc/shuati/web.env
  set +a
fi

copy_pair() {
  local src="/etc/letsencrypt/live/$1" dest="$2" f
  install -d -m 0750 -g shuatiweb "$dest"
  for f in fullchain.pem privkey.pem; do
    install -m 0640 -g shuatiweb "$src/$f" "$dest/$f.new"
  done
  for f in fullchain.pem privkey.pem; do mv "$dest/$f.new" "$dest/$f"; done
}

copy_pair "$SHUATI_HOST" /etc/shuati/tls
if [[ -n ${SHUATI_DOMAIN:-} ]]; then
  copy_pair "$SHUATI_DOMAIN" /etc/shuati/tls/domain
fi
if [[ ${1:-} != --stage ]] && systemctl is-active --quiet shuati-web; then
  runuser -u shuatiweb -- /opt/shuati-caddy validate --adapter caddyfile --config /opt/shuati/current/deploy/Caddyfile
  systemctl restart shuati-web
fi
