# Paisa Mart: READ-ONLY server inspection for the dev environment setup.
# Changes nothing. Prints no secret values (database URLs: set/empty only; file paths are shown).
# Run as ec2-user in EC2 Instance Connect:  bash /tmp/pm-dev-inspect.sh < /dev/null

echo "== instance"
T=$(curl -s -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
for k in instance-id placement/region public-ipv4 instance-type; do
  printf '%s: %s\n' "$k" "$(curl -s -m 3 -H "X-aws-ec2-metadata-token: $T" "http://169.254.169.254/latest/meta-data/$k")"
done

echo "== os and capacity"
. /etc/os-release && echo "$PRETTY_NAME"
echo "cpus: $(nproc)"; free -m | head -2; df -h /home | tail -1

echo "== tools"
for t in bun pm2 nginx certbot htpasswd openssl python3 git; do printf '%-9s %s\n' "$t" "$(command -v "$t" || echo MISSING)"; done
echo "bun $(bun --version 2>&1)  pm2 $(pm2 -v 2>&1)"

echo "== pm2 processes"
pm2 list
pm2 jlist 2>/dev/null | python3 -c '
import json, sys
for p in json.load(sys.stdin):
    e = p.get("pm2_env", {})
    print(p.get("name"), "| cwd:", e.get("pm_cwd"), "| script:", e.get("pm_exec_path"),
          "| interpreter:", e.get("exec_interpreter"), "| max_memory_restart:", e.get("max_memory_restart"))
    env = {k: v for k, v in e.items() if isinstance(v, str)}
    env.update({k: v for k, v in (e.get("env") or {}).items() if isinstance(v, str)})
    for k in sorted(env):
        if k in ("PORT", "NODE_ENV", "TXN_DB", "LEADS_DB", "USER_DB"):
            print("   ", k, "=", env[k])
        elif k.endswith("DATABASE_URL") or k == "POSTGRES_URL":
            print("   ", k, "is set" if env[k] else "is empty")
'

echo "== production backend .env (port/database names; values only for file paths)"
python3 - <<'PY'
import re
try:
    lines = open('/home/ec2-user/paisa-mart-new/backend/.env').read().splitlines()
except OSError as error:
    print('   cannot read .env:', error); lines = []
for line in lines:
    m = re.match(r'\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)', line)
    if not m:
        continue
    k, v = m.group(1), m.group(2).strip().strip('"\'')
    if k in ('PORT', 'NODE_ENV', 'TXN_DB', 'LEADS_DB', 'USER_DB'):
        print('   ', k, '=', v)
    elif k.endswith('DATABASE_URL') or k == 'POSTGRES_URL':
        print('   ', k, 'set' if v else 'empty')
PY

echo "== listening ports"
ss -ltn | awk 'NR==1 || /:(80|443|3000|3100)[ \t]/'

echo "== nginx (structure only)"
ls -la /etc/nginx/conf.d/ 2>&1; ls -la /etc/nginx/sites-enabled/ 2>/dev/null
sudo nginx -T 2>/dev/null | grep -E '^\s*(# configuration file|server_name|listen|proxy_pass|ssl_certificate|root|auth_basic|include /etc/letsencrypt)'

echo "== certificates"
sudo certbot certificates 2>&1 | grep -E 'Certificate Name|Domains|Expiry|No certificates'
systemctl list-timers --all 2>/dev/null | grep -i certbot; sudo crontab -l 2>/dev/null | grep -i certbot

echo "== dns"
getent hosts paisa-mart.com www.paisa-mart.com dev.paisa-mart.com

echo "== folders"
ls -la /home/ec2-user
for d in /home/ec2-user/paisa-mart-dev /home/ec2-user/paisa-mart-dev-data; do
  if test -e "$d"; then echo "$d EXISTS"; else echo "$d absent"; fi
done
ls -la /home/ec2-user/paisa-mart-data 2>&1 | tail -12

echo "== production health (read-only toolkit check)"
python3 -B /home/ec2-user/paisa-mart-deployment/verify.py

echo "== INSPECTION DONE (nothing was changed)"
