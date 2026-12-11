# RU proxy: dashboard, access-log fields and alerts

## What this is

The RU proxy (`193.233.231.180`, nginx in front of gipiti.ru for visitors from Russia)
has a monitoring stack in `/opt/monitoring` (Docker Compose: Prometheus, Alertmanager
with a Telegram receiver, Loki, promtail, Grafana, node-exporter, nginx-exporter). This
doc covers the traffic dashboard, the fields nginx adds to its access log, and the full
list of alerts. The front probe and what to do when Vercel challenges the fronts stay in
`ru-front-alerts.md`.

Copies of the configs that run on the server are in `docs/ops/ru-proxy/`. The server is
the source of truth for everything except the dashboard; after changing a file there,
copy it back here.

## Dashboard

`https://monitoring.gipiti.ru/d/ru-proxy` ("GIPITI · RU-прокси", folder GIPITI, behind
the Grafana login). It is provisioned from a file, so it cannot be edited in the Grafana
UI: change `docs/ops/ru-proxy/dashboard.json`, copy it to
`/opt/monitoring/grafana/dashboards/ru-proxy.json` on the server, and Grafana picks it up
within 30 seconds. The provider file is
`/opt/monitoring/grafana/provisioning/dashboards/ru-proxy.yml` (copy:
`dashboard-provider.yml`); both folders are mounted read-only into the `grafana` service
in `docker-compose.yml`.

Rows and panels (titles are Russian, as in the file):

- "Сейчас": "RPS сейчас"; three totals, "За 24 часа", "За 7 дней", "За 30 дней";
  "Уникальных IP за период"; "Доля 5xx за период"; "Фронты" (the front probe: did Vercel
  answer as usual); "Сертификат, дней" (days until the certificate nginx serves expires).
- "Трафик": "RPS по классам ответов" (2xx, 3xx, 4xx, 5xx); "Запросов за сутки";
  "Время ответа, p50 и p95" (`request_time`; chat answers stream for minutes, so p95 can
  be large); "Активные соединения nginx".
- "Кто заходит": "Топ IP" (with the country, city and provider); "Топ провайдеров"; pie
  charts "Браузеры", "Устройства", "Операционные системы", "Провайдеры, доля среди топ-8"
  (shares among the top 8 providers only); "Страны" (unique IPs and requests per
  country); "Города" (the top 50 cities by unique IPs, with the country); "Топ user
  agent".
- "Проблемы": log panels "Ответы 5xx", "Запросы, на которые Vercel ответил challenge"
  and "Error-лог nginx".
- "Сервер": CPU, "Память" and "Диск /".

How to read it:

- The default range is 24 hours and the time zone is Moscow.
- The `Сайт` variable defaults to `gipiti.ru` and `api.gipiti.ru`. Other values:
  `www.gipiti.ru`, `monitoring.gipiti.ru`, `mcp-monitoring-ru.gipiti.ru`, and All.
- The three totals (24 hours, 7 days, 30 days) do not follow the length of the selected
  range, but they are counted back from the END of the range: with "Yesterday" selected,
  "За 24 часа" shows yesterday.
- Each per-day bar is the 24 hours that end at the bar's mark, so a bar stands at the end
  of its day; today's partial day may be missing.
- Requests of the front probe are excluded everywhere.
- Panels read Loki directly (30 days of the totals take about a second).
- Loki's `max_query_series` is 500. The unique-IP and top-IP queries over 30 days (1208
  addresses, 733 user agents on 2026-12-10) ran without hitting it, but if a panel ever
  shows "maximum of series reached", raise that limit in Loki's config.
- Provider, browser, device and OS exist only for requests made after 2026-12-10 12:21
  MSK. Older history has counts and statuses only.
- Country and city exist only for requests made after 2026-12-10 18:53 MSK. In "Топ IP"
  one address can therefore show as two rows, one with these columns empty and one with
  them filled (the same is true for the provider column across 12:21 MSK).
- City is approximate: a phone on a mobile carrier often resolves to Moscow or to the
  carrier's regional hub. City names are in English only (the DB-IP Lite database has no
  other language for cities); country names are in Russian.
- For a range that reaches back before the afternoon of 2026-12-08, "Топ IP" shows
  `127.0.0.1` at the top and "Уникальных IP за период" is too low: until the server
  cleanup of 2026-12-08, nginx
  sat behind a local `stream` block that split port 443 between the site and a VPN, so
  every visitor request was logged with `remote_addr` `127.0.0.1` (77 thousand of the 104
  thousand requests of the 30 days before 2026-12-10). These are real visitor requests
  (they carry no `traffic` label), so they are counted in every total; only their address
  is lost. From about 15:00 MSK on 2026-12-08 the address is the visitor's.
- Visitor IPs are personal data, which is why the dashboard stays behind the login.

Two older dashboards made by hand live in Grafana's own database and were not touched:
"Node Exporter Full" and "Nginx logs".

## Access-log fields

The log is `/var/log/nginx/access.log`, one JSON object per line (`log_format
json_combined` in `/etc/nginx/nginx.conf`), rotated daily, 14 days kept.

| field                    | meaning                                                          |
|--------------------------|------------------------------------------------------------------|
| `time`                   | time of the request                                              |
| `host`                   | the Host header                                                  |
| `remote_addr`            | client address (`127.0.0.1` for every request before about 15:00 MSK on 2026-12-08, see Dashboard) |
| `request`                | request line                                                     |
| `status`                 | response status                                                  |
| `body_bytes_sent`        | bytes of the body sent                                           |
| `request_time`           | full request time, seconds                                       |
| `upstream_response_time` | time Vercel took to answer                                       |
| `upstream_addr`          | upstream address                                                 |
| `vercel_mitigated`       | the `x-vercel-mitigated` header of Vercel's answer, empty if none |
| `http_user_agent`        | the User-Agent header                                            |
| `ua_browser`             | browser family (added 2026-12-10)                                |
| `ua_device`              | device class (added 2026-12-10)                                  |
| `ua_os`                  | operating system (added 2026-12-10)                              |
| `asn`                    | autonomous system number of the client address (added 2026-12-10) |
| `asn_org`                | its organisation, the provider (added 2026-12-10)                |
| `country`                | ISO country code of the client address, e.g. `RU` (added 2026-12-10) |
| `country_name`           | the country's Russian name, e.g. `Россия` (added 2026-12-10)     |
| `city`                   | the city's English name, e.g. `Krasnodar` (added 2026-12-10)     |

The `ua_*` fields are computed by `map` blocks in `log-enrichment.conf`. A request is a
bot (`$ua_is_bot`) when the user agent is empty or matches crawlers, link previewers,
monitors, scanners, headless browsers and HTTP libraries (curl, wget, python,
go-http-client, okhttp, axios, node-fetch, undici, java, postman and the like). `bot\b` also catches the rare phone whose model name ends in
"bot" (CUBOT), which is then counted as a bot.

- `ua_browser`: `none` (no user agent at all), `bot`, `yandex`, `edge`, `opera`,
  `samsung`, `miui`, `firefox`, `webview`, `chrome`, `safari`, `other`. Yandex, Edge,
  Opera, Samsung and MIUI all carry `Chrome/` too, and every Chromium browser carries
  `Safari/`, so the specific names are matched first and `chrome` before `safari`. The
  Yandex app (`YaApp_…` tokens) counts as `yandex`.
  `webview` is an app's built-in browser: Android marks it `; wv)`, iOS leaves out the
  `Safari/` token.
- `ua_device`: `bot`, `tablet`, `mobile`, `desktop`, `other`. An iPad in desktop mode
  calls itself a Mac and is counted as `desktop`.
- `ua_os`: `ios`, `android`, `windows`, `macos`, `linux`, `other` (a bot is always
  `other`). iOS says "like Mac OS X" and Android says "Linux", so they are matched first.

`asn` and `asn_org` come from the DB-IP ASN Lite database
(`/usr/share/GeoIP/dbip-asn-lite.mmdb`, the December 2026 build, CC BY 4.0, which is why
the dashboard carries a "data by DB-IP" line) through the nginx module
`libnginx-mod-http-geoip2` (Ubuntu package; apt installed `libnginx-mod-stream` with it
as a dependency, which is loaded and unused).

`country`, `country_name` and `city` come from the DB-IP City Lite database
(`/usr/share/GeoIP/dbip-city-lite.mmdb`, the December 2026 build, CC BY 4.0, 59 MB
gzipped, 125 MB unpacked) through a second `geoip2` block in the same file.

All of it lives in `/etc/nginx/conf.d/log-enrichment.conf`. These variables are read only
when a log line is written and do not change how a request is served. The internal
`stub_status` location no longer writes to the access log.

## Updating the databases

There are two files in `/usr/share/GeoIP/`: `dbip-asn-lite.mmdb` (provider) and
`dbip-city-lite.mmdb` (country and city). Both must stay in place: nginx will not start if
either is missing or broken, so there is no automatic update. By hand, about once a
quarter. Provider file:

```bash
ssh gipiti-proxy
cd /root
rm -f dbip-asn-lite.mmdb dbip-asn-lite.mmdb.gz
curl -4 -fsS -o dbip-asn-lite.mmdb.gz https://download.db-ip.com/free/dbip-asn-lite-YYYY-MM.mmdb.gz
gunzip dbip-asn-lite.mmdb.gz
cp -a /usr/share/GeoIP/dbip-asn-lite.mmdb /usr/share/GeoIP/dbip-asn-lite.mmdb.prev
install -m 644 dbip-asn-lite.mmdb /usr/share/GeoIP/dbip-asn-lite.mmdb
nginx -t && systemctl reload nginx
```

The `rm` makes the steps safe to repeat: a file left from the last update makes `gunzip`
stop, and the next lines would then install the old file with no error.

City file, the same way with its own name:

```bash
ssh gipiti-proxy
cd /root
rm -f dbip-city-lite.mmdb dbip-city-lite.mmdb.gz
curl -4 -fsS -o dbip-city-lite.mmdb.gz https://download.db-ip.com/free/dbip-city-lite-YYYY-MM.mmdb.gz
gunzip dbip-city-lite.mmdb.gz
cp -a /usr/share/GeoIP/dbip-city-lite.mmdb /usr/share/GeoIP/dbip-city-lite.mmdb.prev
install -m 644 dbip-city-lite.mmdb /usr/share/GeoIP/dbip-city-lite.mmdb
nginx -t && systemctl reload nginx
```

Use `install` (it puts a new file in place), never `cp` over the live file: running
workers have it mapped. If `nginx -t` fails, `install` the `.prev` file back before doing
anything else. The download works over IPv4 only from this server.

## Logs in Loki

promtail (`/opt/monitoring/promtail/config.yml`) ships the access log as `{job="nginx"}`
with the labels `host` and `status`, and since 2026-12-10 the error log as
`{job="nginx_error"}`. Lines from `127.0.0.1` get the label `traffic="probe"`: the front
probe (three requests a minute) and the certificate check (one TLS handshake an hour,
which nginx logs as a 400). Queries about visitors use `traffic!="probe"`. Provider,
browser and the other fields are not labels; a query reads them from the line with
`| json`.

Three things to know:

1. Apply a config change with `docker restart promtail`, never by recreating the
   container: its positions file (`/tmp/positions.yaml`) is inside the container, so a
   recreate re-reads the whole current log file. Because of the timestamp limit below, the
   re-read lines get the time of the recreate, not their own: the whole file since the last
   rotation lands as one spike in RPS and in the 24-hour total, and promtail's counters
   jump by the day's totals in one scrape, which can fire `SiteVisitorsChallenged`
   falsely. A lasting fix would be a volume for `/tmp/positions.yaml`; it is not done.
2. The three config files mounted one by one (`promtail/config.yml`,
   `prometheus/prometheus.yml`, `prometheus/alerts.yml`) must be written in place
   (`cat new > file`). A file put in place by rename gets a new inode that the running
   container does not see.
3. The selectors of promtail's `match` stages do not accept backtick strings, although
   `promtail -check-syntax` says the file is fine. Test a change with a dry run before
   applying it:

   ```bash
   tail -400 /var/log/nginx/access.log | docker run --rm -i --network none \
     -v <new config>:/etc/promtail/config.yml:ro grafana/promtail:latest \
     -config.file=/etc/promtail/config.yml --stdin --dry-run
   ```

Known limit, older than this work: the pipeline's `timestamp` stage names a source
(`time`) that the `json` stage does not extract, so Loki's timestamps are the moment
promtail read the line (within a second or two of the request while promtail is running).

Loki retention is off: it keeps everything (150 MB on 2026-12-10).

## Metrics for the alerts

promtail counts visitor requests to `gipiti.ru`, `api.gipiti.ru` and `www.gipiti.ru`
(only those hosts: a scanner's Host header is arbitrary and must not become a label) as
`promtail_custom_nginx_site_requests_total{host, status}`, and those Vercel answered with
`x-vercel-mitigated` as `promtail_custom_nginx_site_vercel_mitigated_total`. Requests of Yandex's crawler
(`YandexBot/`, `YandexMobileBot/` in the user agent) are counted as
`promtail_custom_nginx_yandexbot_requests_total{host, status}`; it was added after Yandex
got 403 from 2026-11-26 to 2026-12-08 and nobody noticed. Prometheus
scrapes them from `promtail:9080` (job `promtail`). The counters restart from zero on
every `docker restart promtail`, and a series disappears after 24 hours without a
matching request (`max_idle_duration`).

`/usr/local/bin/tls-cert-metrics.sh` (copy: `tls-cert-metrics.sh`), run hourly by
`tls-cert-metrics.timer`, reads the certificate nginx actually serves (from the socket,
not from `/etc/letsencrypt`, so a renewal nginx did not pick up still shows the old date)
and writes `gipiti_tls_cert_not_after_timestamp_seconds` and
`gipiti_tls_cert_last_check_timestamp_seconds` to
`/var/lib/node_exporter/textfile/tls_cert.prom`.

## Alerts

All rules are in `/opt/monitoring/prometheus/alerts.yml` and all go to the owner's
Telegram through Alertmanager (grouped every 5 minutes, repeated every 4 hours, a
RESOLVED message when it clears; how delivery works is in `ru-front-alerts.md`).

| rule                      | severity | fires when                                                       | delay |
|---------------------------|----------|------------------------------------------------------------------|-------|
| `HighCPU`                 | warning  | CPU use above 80% (5 minute average)                             | 5 min |
| `HighMemory`              | warning  | memory use above 85%                                             | 5 min |
| `DiskSpaceLow`            | critical | disk `/` more than 85% full                                      | 5 min |
| `NginxDown`               | critical | `nginx_up == 0`                                                  | 1 min |
| `RuFrontVercelChallenge`  | critical | a front probe was challenged by Vercel                           | none  |
| `RuFrontUnexpectedAnswer` | warning  | a front probe gets an unusual answer, without a challenge        | 10 min |
| `RuFrontProbeStale`       | warning  | the front probe has not run for 10 minutes                       | 5 min |
| `SiteHigh5xx`             | critical | 10 or more visitor 5xx in 5 minutes and above 5% of requests     | 2 min |
| `SiteVisitorsChallenged`  | warning  | 5 or more visitor requests answered with a challenge in 10 minutes | none |
| `YandexBotRefused`        | warning  | 3 or more answers 403, 429 or 5xx to Yandex's crawler in 30 minutes (404 not counted) | none |
| `TlsCertExpiresSoon`      | warning  | the served certificate expires in under 14 days                  | 10 min |
| `TlsCertCheckStale`       | warning  | no certificate check for 3 hours                                 | 10 min |
| `MonitoringTargetDown`    | warning  | any Prometheus target is down (`up == 0`)                        | 5 min |

Two rules are written with care (see the comments in `alerts.yml`). `SiteHigh5xx` has the
share as its left operand, so the message prints the share. `SiteVisitorsChallenged`
compares the counter with its value 10 minutes ago instead of using `increase()`:
`increase()` cannot see the first value of a series that has just appeared, which is the
burst this rule exists for. After a promtail restart the counter starts again from zero,
so the rule is blind for up to 10 minutes. `YandexBotRefused` subtracts per series (a new
or restarted series counts from its own value), so it has no blind window.

Groups: `vps_alerts` (the first four), `ru_fronts` (the next three, described in
`ru-front-alerts.md`) and `site` (the last six; the first five added 2026-12-10, `YandexBotRefused` 2026-12-11).

The `SiteVisitorsChallenged` threshold (5 in 10 minutes) is a first guess, to be adjusted
after some days of data.

Not covered: nothing outside the server watches it, so if the server or its network goes
down no alert is sent (Alertmanager runs on the same machine). The owner postponed an
external check on 2026-12-10.

## Undo

Backups of every changed file are on the server in
`/root/backup-20261210-121547-dashboard/`: `docker-compose.yml`, `prometheus.yml`,
`alerts.yml`, `promtail-config.yml`, `nginx-step3/` (`nginx.conf` and `stub-status` as
they were before the `ua_*` fields) and `nginx-step4/` (`nginx.conf` and
`log-enrichment.conf` as they were before the provider fields). Per part:

- nginx fields: copy `nginx-step3/nginx.conf` to `/etc/nginx/nginx.conf` and
  `nginx-step3/stub-status` to `/etc/nginx/sites-enabled/stub-status`, delete
  `/etc/nginx/conf.d/log-enrichment.conf`, then `nginx -t && systemctl reload nginx`.
  The two module packages can stay installed.
- geo fields (country and city): remove the three fields (`country`, `country_name`,
  `city`) from `log_format json_combined` in `/etc/nginx/nginx.conf` and the second
  `geoip2` block (the one for `dbip-city-lite.mmdb`) from
  `/etc/nginx/conf.d/log-enrichment.conf`, then `nginx -t && systemctl reload nginx`. The
  copies of both files from before this change are in
  `/root/backup-20261210-121547-dashboard/nginx-step-geo/`.
- promtail and Prometheus: write the backup files into the live ones in place
  (`cat backup > file`), then `docker restart promtail` and
  `docker kill -s HUP prometheus`.
- certificate metric: `systemctl disable --now tls-cert-metrics.timer`, delete the two
  units in `/etc/systemd/system/`, the script and `tls_cert.prom`.
- dashboard: put `docker-compose.yml` back, run
  `docker compose up -d --no-deps --pull never grafana` in `/opt/monitoring`, delete
  `/opt/monitoring/grafana/`.
