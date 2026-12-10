---
date: 2026-12-10
status: done
branch: docs/ru-proxy-dashboard
session: 6a09313c-bf95-44f4-82c1-977ad72aeecd
---

# RU proxy: traffic dashboard, richer logs and the missing alerts

## Context

The RU proxy (`193.233.231.180`, nginx in front of gipiti.ru for Russian traffic) has a
monitoring stack in `/opt/monitoring` (Prometheus, Alertmanager to Telegram, Loki, promtail,
Grafana 12.4 at `monitoring.gipiti.ru`), but Grafana has **no dashboards**, and the access log
says nothing about who the visitor is beyond an IP and a raw user agent. The owner wants to open
one page and see: RPS, requests per day / week / month, which IPs, which providers, which
browsers and devices. He also wants the gaps from the alert review closed, except the external
"server is down" check, which he postponed.

Decisions already made by the owner (2026-12-10): provider / browser / device are added **in
nginx itself** (so they are in the log file, in `vps-logs` and in Grafana); I apply the changes
over ssh, step by step, with a backup before each step; no external uptime check for now.

Facts found on the server: Loki already holds 30+ days of access logs (7 to 25 thousand lines a
day, about 400 unique visitor IPs a day) and a 7-day "unique IPs" query takes 0.3 s, so the
dashboard reads Loki directly and no new storage is needed. Loki's `host` and `status` labels are
small (9 and 15 values). `libnginx-mod-http-geoip2` is in the Ubuntu repository for the installed
nginx 1.24. The DB-IP ASN Lite database (5.3 MB gzipped, free, no account, CC BY 4.0) downloads
from the server over IPv4.

## What changes

### 1. nginx (production path, the careful part)

- New `/etc/nginx/conf.d/log-enrichment.conf`:
  - `map $http_user_agent` into three low-cardinality variables: `$ua_browser` (yandex, chrome,
    safari, edge, opera, firefox, samsung, miui, bot, other, none), `$ua_device` (mobile, tablet,
    desktop, bot) and `$ua_os` (ios, android, windows, macos, linux, other). Yandex Browser is
    half of the traffic, so it is matched before Chrome.
  - `geoip2 /usr/share/GeoIP/dbip-asn-lite.mmdb` giving `$geoip2_asn` and `$geoip2_asn_org`.
- `log_format json_combined` in `/etc/nginx/nginx.conf` gets five fields at the end: `asn`,
  `asn_org`, `ua_browser`, `ua_device`, `ua_os`. Existing fields keep their names and order.
- `access_log off` on the internal `stub_status` location (5 760 lines a day of exporter noise).
- Install `libnginx-mod-http-geoip2` from the Ubuntu repository with service restarts blocked
  during the install (`policy-rc.d`), so apt cannot restart nginx by itself; then `nginx -t` and
  a graceful `reload` (running chat streams finish on the old workers).
- Download `dbip-asn-lite-2026-12.mmdb.gz` from `download.db-ip.com` (5.3 MB) once. No automatic
  update: a broken database file would stop nginx from starting, and provider data ages slowly.
  The doc gets the manual update steps (download next to it, `nginx -t`, rename, reload).

### 2. promtail and Prometheus

- `/opt/monitoring/promtail/config.yml`:
  - label `traffic="probe"` on lines from `127.0.0.1` (the front probe makes 4 320 requests a
    day, which would inflate every count by a third);
  - a second job for `/var/log/nginx/error.log` (`job="nginx_error"`), which is on disk only now;
  - a `metrics` stage: a request counter by `host` and `status`, and a counter of visitor
    requests that came back with `vercel_mitigated`.
  - Applied with `docker restart promtail`, **not** a recreate: its positions file lives inside
    the container, and a recreate would re-read today's log into the new streams and double
    today's numbers.
- `/opt/monitoring/prometheus/prometheus.yml`: scrape `promtail:9080`.
- A small `tls-cert-metrics.sh` with an hourly systemd timer writing the certificate's expiry
  time to the node-exporter textfile directory (same pattern as `ru-front-probe.sh`).
- `/opt/monitoring/prometheus/alerts.yml`, new group `site`, all to the same Telegram chat:
  - `SiteHigh5xx` (critical): more than 5% of visitor requests to `gipiti.ru` / `api.gipiti.ru`
    end in 5xx for 5 minutes, with a floor of 10 such answers so one failure at night is silent.
  - `SiteVisitorsChallenged` (warning): Vercel challenged real visitor requests. The threshold
    is set after looking at how many are challenged on a normal day.
  - `TlsCertExpiresSoon` (warning): fewer than 14 days left (certbot renews at 30, so this means
    renewal is broken).
  - `MonitoringTargetDown` (warning): a scrape target (node, nginx or promtail exporter) is down
    for 5 minutes.

### 3. Grafana

- `docker-compose.yml`: two read-only mounts for the `grafana` service (dashboard provisioning
  config and a dashboards folder), then `docker compose up -d grafana` (about 10 s of Grafana
  downtime, its data volume stays). No credentials are needed this way.
- One dashboard, "GIPITI · RU-прокси", Moscow time, default range 24 h, a `host` variable
  (default `gipiti.ru` and `api.gipiti.ru`), probe traffic excluded everywhere:
  - **Сейчас**: RPS, requests in the last 24 h / 7 days / 30 days, unique IPs in the range,
    share of 5xx, state of the three fronts, days until the certificate expires.
  - **Трафик**: RPS by status class, requests per day (bars, 30 days), p50 / p95 response time.
  - **Кто заходит**: top IPs with provider and request count, top providers, browsers, devices,
    operating systems (tables and pie charts over the selected range).
  - **Проблемы**: 5xx and challenged requests as log lines, the nginx error log.
  - **Сервер**: CPU, memory, disk.
  - A footer line "IP to ASN data by DB-IP" (the licence asks for attribution).
- Provider, browser and device exist only from the moment nginx starts writing them; older
  history shows RPS, counts and IPs but not those three.

### 4. Repository (branch `docs/ru-proxy-dashboard` from `main`; PR #391 is merged)

- `docs/ops/ru-proxy-monitoring.md`: what the dashboard shows, the new log fields, the full alert
  list, how to update the ASN database, how to undo each part.
- `docs/ops/ru-proxy/`: copies of what runs on the server and holds no secrets
  (`dashboard.json`, `alerts.yml`, `promtail-config.yml`, `log-enrichment.conf`).
- `docs/ops/ru-front-alerts.md`: a link to the new doc.
- This plan in `docs/plans/` (saved by the hook; `status: done` at the end).

## Order of work

Every server step starts with a backup into `/root/backup-20261210-<time>-dashboard/` and ends
with a check; a failed check means restoring the backup before going on.

1. Grafana provisioning and the dashboard on the data that exists today (no production risk).
2. promtail (probe label, error log, metrics), Prometheus scrape, cert metric, new alert rules.
3. nginx: user-agent maps and the three `ua_*` log fields; `nginx -t`, reload, read a log line.
4. nginx: geoip2 module, the database, the two `asn*` fields; `nginx -t`, reload, read a line.
5. Dashboard panels for providers, browsers, devices and operating systems.
6. Docs, config copies, `pnpm check`, memory note about the server.

## Risks

- **nginx is the only way in for Russian visitors.** Each change is validated with `nginx -t`
  before a graceful reload; apt is kept from restarting the service; after each reload I check
  the error log, a request through the proxy (`curl --resolve`) and the front probe's metrics.
  Undo: put `nginx.conf` back, delete `log-enrichment.conf`, reload; the module can stay unused.
- **The database file must stay in place**, or nginx will not start after a reboot. It is
  written once and never touched by a timer; the doc says so.
- **Visitor IPs become easy to browse** in Grafana. It stays behind the Grafana login, as today.
- Loki gets one new label with two values; providers and browsers are fields in the line, not
  labels, so stream count does not grow.
- The `SiteVisitorsChallenged` threshold is a guess until a few days of data exist; it may need
  one adjustment.

## Verification

- nginx: `nginx -t` clean, empty error log after each reload, a fresh access-log line carries the
  five new fields with sensible values, `https://gipiti.ru` and an API route answer through the
  proxy, the probe still reports the usual 403 / 404 / 401.
- promtail / Loki: `{job="nginx_error"}` exists, probe lines carry `traffic="probe"`, today's
  line count did not jump (no double read).
- Prometheus: all targets up, every rule `health: ok`, the new counters are present, each alert
  expression evaluates; Alertmanager log shows no failed notify.
- Grafana: provisioning log without errors; every panel's query run directly against Loki /
  Prometheus returns data. I cannot sign in to Grafana myself, so the last look at the page is
  the owner's (or he signs in in the browser pane and I check it there).
- Repository: `pnpm check`.

## Not in this plan

The external "server is down" check (postponed by the owner), Loki retention, moving promtail to
Alloy, pinning the `:latest` image tags.

## Departures from the plan

- The Context says Grafana had no dashboards. It had two made by hand ("Node Exporter
  Full" and "Nginx logs"), stored in Grafana 12's unified storage, which the check of the
  legacy table missed. They were not touched.
- apt installed `libnginx-mod-stream` as a dependency of the geoip2 module. It is loaded
  and unused.
- A fifth rule, `TlsCertCheckStale`, was added for a certificate check that stopped
  running.
- The certificate is read from the listening socket, which adds one logged 400 an hour,
  labelled as probe traffic.
- `ua_browser` also has the value `webview`, and `ua_device` has `other`.
- The dashboard has three panels the plan did not list: "Провайдеры, доля", "Топ user
  agent" and "Активные соединения nginx".
- The repo folder `docs/ops/ru-proxy/` also holds `dashboard-provider.yml` and
  `tls-cert-metrics.sh`.
- The last look at the rendered dashboard needs the owner's Grafana sign-in.
- A review after the work changed the two alert expressions (`SiteHigh5xx` now has the
  share as its left operand; `SiteVisitorsChallenged` compares the counter with its value
  10 minutes ago instead of `increase()`), the Yandex pattern (`YaBrowser/`, `YaApp_`,
  `YaSearchBrowser/`), and the certificate script (a failed write no longer replaces the
  good file).
- The visual check in Grafana (the owner signed in) found that pie charts and "Топ …"
  tables were built for a frame shape Grafana does not deliver for instant Loki queries;
  they were rebuilt, the top row became two rows of four, the RPS chart became stacked
  bars and the response-time axis logarithmic.

## Addendum (2026-12-10, asked by the owner after the visual check): country and city

Goal: see where visitors come from. Same method as the provider data.

- Server: download DB-IP City Lite (`dbip-city-lite-2026-12.mmdb.gz`, 59 MB, free,
  CC BY 4.0) to `/usr/share/GeoIP/dbip-city-lite.mmdb`; a second `geoip2` block in
  `/etc/nginx/conf.d/log-enrichment.conf` giving `$geoip2_country_code`, `$geoip2_country_name` and `$geoip2_city`;
  three fields at the end of `log_format json_combined`: `country` (ISO code),
  `country_name` (Russian) and `city` (English; the Lite file has no other language).
  Backup first, `nginx -t`, graceful reload, read a fresh log line.
- Dashboard, row "Кто заходит": countries and cities by unique IPs and by requests; country
  and city columns in "Топ IP".
- Docs: the field table, the database update steps (two files now, both must stay in place),
  the undo steps; the repo copy of `log-enrichment.conf`.
- Risks: the same as for the provider database (a missing file stops nginx from starting).
  City data for mobile carriers is rough: a phone on a federal carrier is often placed in
  Moscow or in the carrier's regional hub.
- Verification: `nginx -t`, empty error log, a request through the proxy answers 200, a
  fresh line carries `country` and `city`, every dashboard query runs, a look at the panels
  in Grafana, `pnpm check`.
