#!/bin/bash
# Run with bash from a reviewed checkout on a dedicated Ubuntu host.
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(id -u)" = 0
host=${1:?pass public IPv4}
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$host"
# Preserve a configured domain on later one-argument upgrades.
domain=""
if test -f /etc/shuati/web.env; then
  domain=$(sed -n 's/^SHUATI_DOMAIN=//p' /etc/shuati/web.env)
fi
if (( $# >= 2 )); then domain=$2; fi
if [[ -n "$domain" ]]; then
  [[ ${#domain} -le 253 && "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || { echo "Invalid domain" >&2; exit 1; }
  test -s "/etc/letsencrypt/live/$domain/privkey.pem"
  openssl x509 -in "/etc/letsencrypt/live/$domain/fullchain.pem" -checkend 0 -noout
  openssl verify -verify_hostname "$domain" -untrusted "/etc/letsencrypt/live/$domain/chain.pem" "/etc/letsencrypt/live/$domain/cert.pem"
fi
test -f "/etc/letsencrypt/live/$host/privkey.pem"
test -x /opt/shuati-acme/bin/certbot
test -x /opt/shuati-caddy
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
command -v age >/dev/null || apt-get install -y --no-install-recommends age
rev=$(git rev-parse HEAD)
app=/opt/shuati
dir="$app/releases/$rev"
if test -L "$app/current"; then
  grep -Fxq "SHUATI_HOST=$host" /etc/shuati/api.env
  # The previous release may still use the header-only verification pipeline.
  bash deploy/backup.sh
fi
install -d -m0755 "$dir" /etc/shuati /var/www/shuati-acme
git archive "$rev" | tar xf - -C "$dir"
for u in shuati shuatiweb; do
  id "$u" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$u"
done
cd "$dir"
if ! test -f /etc/shuati/api.env; then
  (umask 077; printf 'SHUATI_PROD=1\nSHUATI_HOST=%s\nDJANGO_SECRET_KEY=%s\n' "$host" "$(openssl rand -hex 48)" > /etc/shuati/api.env)
fi
grep -Fxq "SHUATI_HOST=$host" /etc/shuati/api.env
test -s /etc/shuati/backup.key || (umask 077;age-keygen -o /etc/shuati/backup.key)
systemctl enable --now postgresql
runuser -u postgres -- psql -Atc "select 1 from pg_roles where rolname='shuati'" |grep -q 1 || runuser -u postgres -- createuser shuati
runuser -u postgres -- psql -Atc "select 1 from pg_database where datname='shuati'" |grep -q 1 || runuser -u postgres -- createdb -O shuati shuati
python3 -m venv .venv
.venv/bin/pip --disable-pip-version-check install -r requirements.txt
install -m755 deploy/manage.sh /usr/local/sbin/shuati-manage
install -m755 deploy/renew.sh /usr/local/sbin/shuati-renew
install -m755 deploy/backup.sh /usr/local/sbin/shuati-backup
for unit in deploy/*.service;do install -m644 "$unit" /etc/systemd/system/;done
set -a;source /etc/shuati/api.env;set +a
export SHUATI_DOMAIN="$domain"
install -d -m0755 deploy/sites
if [[ -n "$domain" ]]; then
  install -m0644 deploy/domain.caddy deploy/sites/domain.caddy
else
  rm -f deploy/sites/domain.caddy
fi
/usr/local/sbin/shuati-renew --stage
runuser -u shuatiweb -- /opt/shuati-caddy validate --adapter caddyfile --config "$dir/deploy/Caddyfile"
cd backend
runuser -u shuati -- ../.venv/bin/python manage.py check --deploy
runuser -u shuati -- ../.venv/bin/python manage.py migrate --noinput
install -d -o shuati -g shuati staticfiles
runuser -u shuati -- ../.venv/bin/python manage.py collectstatic --noinput --verbosity=0
chown -R root:root staticfiles
cd ..
systemctl daemon-reload
printf 'SHUATI_HOST=%s\nSHUATI_DOMAIN=%s\n' "$host" "$domain" >/etc/shuati/web.env.new
mv /etc/shuati/web.env.new /etc/shuati/web.env
ln -sfn "$dir" "$app/next"
mv -Tf "$app/next" "$app/current"
systemctl stop shuati-verify.service 2>/dev/null || true
systemctl enable shuati shuati-web
systemctl restart shuati shuati-web
for entry in "$host" "$domain"; do
  [[ -n "$entry" ]] || continue
  curl -fsS --retry 7 --retry-connrefused --resolve "$entry:443:127.0.0.1" "https://$entry/health/"
done
cat > /etc/cron.d/shuati <<'CRON'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
22 */6 * * * root /opt/shuati-acme/bin/certbot renew --quiet --deploy-hook /usr/local/sbin/shuati-renew
15 3 * * * root /usr/local/sbin/shuati-backup
21 3 * * * root /usr/local/sbin/shuati-manage clearsessions
CRON
chmod 644 /etc/cron.d/shuati
systemctl enable --now cron
/usr/local/sbin/shuati-backup
echo "READY $rev"
