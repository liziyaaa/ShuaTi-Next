#!/bin/bash
# Run with bash from a reviewed checkout on a dedicated Ubuntu host.
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(id -u)" = 0
host=${1:?pass public IPv4}
test -f "/etc/letsencrypt/live/$host/privkey.pem"
test -x /opt/shuati-acme/bin/certbot
test -x /opt/shuati-caddy
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
command -v age >/dev/null || apt-get install -y --no-install-recommends age
rev=$(git rev-parse HEAD)
repo=$PWD
app=/opt/shuati
dir="$app/releases/$rev"
install -d -m0755 "$dir" /etc/shuati /var/www/shuati-acme
git archive "$rev" | tar xf - -C "$dir"
for u in shuati shuatiweb; do
  id "$u" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$u"
done
cd "$dir"
if ! test -f /etc/shuati/api.env; then
  (umask 077; printf 'SHUATI_PROD=1\nSHUATI_HOST=%s\nDJANGO_SECRET_KEY=%s\n' "$host" "$(openssl rand -hex 48)" > /etc/shuati/api.env)
fi
printf 'SHUATI_HOST=%s\n' "$host" >/etc/shuati/web.env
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
cd backend
runuser -u shuati -- ../.venv/bin/python manage.py check --deploy
if test -L "$app/current"; then /usr/local/sbin/shuati-backup; fi
runuser -u shuati -- ../.venv/bin/python manage.py migrate --noinput
install -d -o shuati -g shuati staticfiles
runuser -u shuati -- ../.venv/bin/python manage.py collectstatic --noinput --verbosity=0
chown -R root:root staticfiles
cd ..
systemctl daemon-reload
/usr/local/sbin/shuati-renew
runuser -u shuatiweb -- /opt/shuati-caddy validate --adapter caddyfile --config "$dir/deploy/Caddyfile"
ln -sfn "$dir" "$app/next"
mv -Tf "$app/next" "$app/current"
systemctl stop shuati-verify.service 2>/dev/null || true
systemctl enable shuati shuati-web
systemctl restart shuati shuati-web
curl -fsS --retry 7 --retry-connrefused --resolve "$host:443:127.0.0.1" "https://$host/health/"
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
if ! test -e /root/shuati-invite; then
  (umask 077; /usr/local/sbin/shuati-manage shell -c 'from study.models import Invite;print(Invite.objects.create(publisher=True).code)' | tail -1 >/root/shuati-invite)
fi
echo "READY $rev"
