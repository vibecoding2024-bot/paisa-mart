# Paisa Mart: READ-ONLY EC2 check used to plan the dev site (docs/dev-environment/README.md).
# How to run: open EC2 Instance Connect as ec2-user, paste this whole file, press Enter.
# It saves no file (no /tmp copy), starts nothing (PM2 is queried only if its daemon already runs),
# runs neither certbot nor verify.py (certificates are read with openssl), and prints no secret values:
# .env and PM2 settings show only ports, NODE_ENV, database paths and the safety flags.
bash <<'PM_READONLY_CHECK'
# Paisa Mart: READ-ONLY server check for planning the dev site.
# Changes nothing, saves no files, restarts nothing, starts nothing. Secret values are never printed.
H=/home/ec2-user; APP=$H/paisa-mart-new; BE=$APP/backend
FILTER='
import json, re, sys
safe = re.compile(r"^(PORT|HOST|NODE_ENV)$|(_DB|_DB_PATH|_DATA_DIR)$")
flag = re.compile(r"^(ALLOW_DEV_OTP|PAYMENTS_ENABLED|REVIEW_ACCOUNT_[A-Z0-9_]*|EXPO_PUBLIC_TEST_ENV)$")
plain = ("", "0", "1", "true", "false", "on", "off", "yes", "no")
def show(env, pad):
    for k in sorted(env):
        v = str(env[k]).strip().strip(chr(34) + chr(39))
        if safe.search(k): out = v
        elif flag.match(k): out = v if v.lower() in plain else "set (value hidden)"
        elif k.endswith("DATABASE_URL"): out = "set (value hidden)" if v else "empty"
        else: continue
        print(pad + k + " = " + out)
if sys.argv[1] == "pm2":
    text = sys.stdin.read()
    start = re.search(r"^\[(\{|\])", text, re.M)
    rows = json.JSONDecoder().raw_decode(text[start.start():])[0] if start else []
    for p in rows:
        e = p.get("pm2_env", {})
        print("  [%s] %s  status=%s  restarts=%s" % (p.get("pm_id"), p.get("name"), e.get("status"), e.get("restart_time")))
        print("      cwd=%s  script=%s  interpreter=%s" % (e.get("pm_cwd"), e.get("pm_exec_path"), e.get("exec_interpreter")))
        env = {k: v for k, v in e.items() if isinstance(v, (str, int)) and k.isupper()}
        env.update({k: v for k, v in (e.get("env") or {}).items() if isinstance(v, (str, int))})
        show(env, "      ")
else:
    env = {}
    for line in sys.stdin:
        m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)", line)
        if m: env[m.group(1)] = m.group(2)
    show(env, "  ")
'

echo "== 1. instance"
T=$(curl -s -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
for k in instance-id placement/region public-ipv4 instance-type; do
  printf '  %-18s %s\n' "$k" "$(curl -s -m 3 -H "X-aws-ec2-metadata-token: $T" "http://169.254.169.254/latest/meta-data/$k")"
done
. /etc/os-release; echo "  os: $PRETTY_NAME | cpus: $(nproc) | $(uptime -p)"

echo "== 2. memory"
free -m | head -2 | sed 's/^/  /'
S=$(swapon --show --noheadings 2>/dev/null); echo "  swap: ${S:-none}"
ps -eo user,pid,rss,etime,comm --sort=-rss | head -7 | sed 's/^/  /'

echo "== 3. disk"
df -h -x tmpfs -x devtmpfs | sed 's/^/  /'
sudo du -sh "$APP" "$BE/public" "$BE/.frontend-releases" "$BE/.frontend-backups" "$BE/node_modules" "$H/paisa-mart-deployment" "$H/paisa-mart-data" 2>/dev/null | sed 's/^/  /'
echo "  releases (newest 8):"; ls -t "$BE/.frontend-releases" 2>/dev/null | head -8 | sed 's/^/    /'
echo "  backups: $(ls "$BE/.frontend-backups" 2>/dev/null | wc -l) folders"

echo "== 4. database files (paths and sizes only, not opened)"
sudo find "$H" -xdev \( -name node_modules -o -name .frontend-releases -o -name .frontend-backups \) -prune -o -type f \( -name '*.db' -o -name '*.sqlite' -o -name '*.sqlite3' -o -name '*.db-wal' \) -printf '  %12s bytes  %p\n' 2>/dev/null

echo "== 5. PM2 (only asked if already running, so nothing is started)"
systemctl list-unit-files 'pm2*' --no-pager --no-legend 2>/dev/null | sed 's/^/  unit: /'
for u in ec2-user root; do
  if pgrep -u "$u" -f 'PM2 v' >/dev/null; then
    echo "  -- PM2 daemon running as $u"
    if [ "$u" = ec2-user ]; then P="pm2"; else P="sudo -H env PATH=$PATH pm2"; fi
    $P list </dev/null 2>&1 | sed 's/^/  /'
    $P jlist </dev/null 2>/dev/null | python3 -c "$FILTER" pm2
  else
    echo "  -- no PM2 daemon for $u"
  fi
done

echo "== 6. production backend .env (ports, database paths, safety flags; secrets hidden)"
if [ -r "$BE/.env" ]; then python3 -c "$FILTER" envfile < "$BE/.env"; else echo "  $BE/.env not readable or missing"; fi

echo "== 7. listening ports"
sudo ss -ltnpH | awk '{printf "  %-26s %s\n", $4, $6}'

echo "== 8. web server (config files read, nothing run)"
for s in nginx httpd caddy; do printf '  %-6s %s\n' "$s" "$(systemctl is-active "$s" 2>/dev/null)"; done
sudo grep -rHnE '^\s*(server_name|listen|location|proxy_pass|root|ssl_certificate|auth_basic|return|include)\b' /etc/nginx/nginx.conf /etc/nginx/conf.d /etc/nginx/default.d /etc/nginx/sites-enabled 2>/dev/null | sed 's/^/  /'
sudo grep -nE '^\S.*\{|reverse_proxy|root |file_server|tls ' /etc/caddy/Caddyfile 2>/dev/null | sed 's/^/  caddy: /'

echo "== 9. certificates (read with openssl; certbot not run)"
for d in $(sudo ls /etc/letsencrypt/live 2>/dev/null | grep -v README); do
  echo "  $d: $(sudo openssl x509 -in "/etc/letsencrypt/live/$d/cert.pem" -noout -enddate 2>/dev/null) | $(sudo openssl x509 -in "/etc/letsencrypt/live/$d/cert.pem" -noout -text 2>/dev/null | grep -o 'DNS:[^,]*' | tr '\n' ' ')"
done
systemctl list-timers --all --no-pager 2>/dev/null | grep -iE 'certbot|letsencrypt' | sed 's/^/  timer: /'
sudo crontab -l 2>/dev/null | grep -i certbot | sed 's/^/  root cron: /'

echo "== 10. tools"
for t in bun node pm2 nginx certbot htpasswd openssl python3 git sqlite3; do printf '  %-9s %s\n' "$t" "$(command -v "$t" || echo MISSING)"; done
echo "  bun $(bun --version 2>/dev/null) | node $(node -v 2>/dev/null)"

echo "== 11. folders"
ls -la "$H" | sed 's/^/  /'
for d in "$H/paisa-mart-dev" "$H/paisa-mart-dev-data"; do if [ -e "$d" ]; then echo "  $d EXISTS"; else echo "  $d absent"; fi; done

echo "== 12. production state (read-only)"
echo "  live index: $(sha256sum "$BE/public/index.html" 2>/dev/null | cut -c1-16)"
echo "  FINAL-GOOD-20261006 present: $(test -d "$BE/.frontend-releases/FINAL-GOOD-20261006" && echo yes || echo NO)"
ls "$H/paisa-mart-deployment" 2>/dev/null | sed 's/^/  toolkit: /'
echo "  backend health (127.0.0.1:3000/health): HTTP $(curl -s -m 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/health)"
echo "  public website (https://paisa-mart.com/): HTTP $(curl -s -m 8 -o /dev/null -w '%{http_code}' https://paisa-mart.com/)"

echo "== CHECK DONE: nothing was changed"
PM_READONLY_CHECK
