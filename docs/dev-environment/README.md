# Dev environment: dev.paisa-mart.com

**Status (2026-12-10):** this folder has only the code groundwork. Nothing is set up on the server yet.
Each server step needs explicit approval from the project owner (see [AGENTS.md](../../AGENTS.md) and
[deployment/HANDOFF.md](../../deployment/HANDOFF.md)).

## Purpose

A password-protected copy of the website and API where changes run first, with test data. Only the features
chosen for release then go to production. It runs on the production EC2 instance but shares no process, port,
folder, database, settings file or certificate with production.

## Rules

- **Test data only.** Never copy the production `.env` or any production database to dev.
- **HTTPS from day one.** `paisa-mart.com` sends `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`,
  so browsers refuse plain HTTP on every subdomain.
- **The whole site is behind a password and marked `noindex`.** Certificates appear in public Certificate
  Transparency logs, so the address cannot be kept secret.
- **No live integrations:**
  - none of the settings for SMS (MSG91), VimoPay, the review account or Postgres;
  - `PAYMENTS_ENABLED=false`;
  - `ALLOW_DEV_OTP=true` is allowed here only, never in production.
- **Never touched by dev work:**
  - production's PM2 process `paisa-mart`;
  - `/home/ec2-user/paisa-mart-new` and `/home/ec2-user/paisa-mart-data`;
  - `/etc/nginx/conf.d/paisa-mart.conf`;
  - `.frontend-releases/FINAL-GOOD-20261006`.

## In this repository

| File | What it does |
| --- | --- |
| [mobile/src/lib/api-base.ts](../../mobile/src/lib/api-base.ts) | A test build (`EXPO_PUBLIC_TEST_ENV=1`) may use exactly `https://dev.paisa-mart.com`; every other host under `paisa-mart.com` is still refused. Tests: [scripts/api-isolation.test.ts](../../scripts/api-isolation.test.ts). |
| [mobile/app.config.js](../../mobile/app.config.js) | `APP_VARIANT` unset: returns `app.json` unchanged (the store app). `APP_VARIANT=dev`: "Paisa Mart DEV", package `com.paisamart.app.dev`, scheme `paisamart-dev`, installable beside the store app; it refuses to build unless `EXPO_PUBLIC_API_URL=https://dev.paisa-mart.com` and `EXPO_PUBLIC_TEST_ENV=1`. |
| [inspect-server-readonly.sh](inspect-server-readonly.sh) | The read-only EC2 check used to plan the dev site. Paste it into EC2 Instance Connect. |

Build dev bundles from a clean clone, or pass `--clear`. Expo inlines `EXPO_PUBLIC_*` values at build time,
and a stale Metro cache can carry another build's values. To check the dev variant:

```bash
cd mobile
APP_VARIANT=dev EXPO_PUBLIC_API_URL=https://dev.paisa-mart.com EXPO_PUBLIC_TEST_ENV=1 npx expo config --type public
```

## Proposed server layout (not set up)

| | Production (existing) | Dev (proposed) |
| --- | --- | --- |
| Address | `paisa-mart.com`, `www.paisa-mart.com` | `dev.paisa-mart.com` (GoDaddy A record to the same IP) |
| PM2 process | `paisa-mart`, port 3000 | `paisa-mart-dev`, port 3100, `--max-memory-restart 300M` |
| Code | `/home/ec2-user/paisa-mart-new` | `/home/ec2-user/paisa-mart-dev` |
| SQLite data | `/home/ec2-user/paisa-mart-data` | `/home/ec2-user/paisa-mart-dev-data` (mode 700) |
| nginx | `conf.d/paisa-mart.conf` | `conf.d/paisa-mart-dev.conf`, with basic auth and `X-Robots-Tag: noindex` |
| Certificate | Let's Encrypt, renewed by `certbot-renew.timer` | Its own Let's Encrypt certificate, renewed by the same timer |

**Dev backend `.env`:**
- Set `PORT=3100`, `PUBLIC_BACKEND_URL=https://dev.paisa-mart.com` and a fresh `AUTH_TOKEN_SECRET`.
- Set `TXN_DB`, `LEADS_DB` and `USER_DB` explicitly to the dev data folder. If they are missing, the backend
  creates `payments.db` in its working directory.

**Before setup:**
- Swap is enabled. The instance has about 1 GB of RAM.
- The public IP is confirmed to be an Elastic IP.
- This change is merged.

**Removal:** none of these steps touches production.
1. `pm2 delete paisa-mart-dev && pm2 save`
2. Delete `paisa-mart-dev.conf`, then run `nginx -t` and reload nginx.
3. `certbot delete --cert-name dev.paisa-mart.com`
4. Delete the DNS record.
