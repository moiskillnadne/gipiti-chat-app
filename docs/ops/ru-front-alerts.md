# Alert: Vercel challenges the RU fronts

## Why

The upload, read and voice fronts (`ru-front-upload.md`, `ru-front-read.md`,
`ru-front-voice.md`) all leave the proxy (`193.233.231.180`) from one address,
with nginx's own TLS client. The voice front goes to Vercel's own host
(`ai-gateway.vercel.sh`), and so do the upload and read blocks installed today
(`blob.vercel-storage.com`, the public store host). Our firewall and its system
bypass do not cover those hosts. The planned upload and read blocks go to
`gipiti.ru` instead, which the bypass covers (not switched as of 2026-12-25; see
`ru-front-upload.md`). On 2026-12-09 from 19:12 to about 19:36 MSK
Vercel's bot protection answered every such request with `403` and
`x-vercel-mitigated: challenge` (the "Vercel Security Checkpoint" page). Uploads
from Russia that had worked for a day failed, and nobody was told: the smoke
test found it. It lifted by itself.

## How it works

Everything runs on the proxy and reuses its monitoring stack
(`/opt/monitoring`: Prometheus, Alertmanager with the Telegram receiver,
node-exporter).

- `/usr/local/bin/ru-front-probe.sh`, run every minute by
  `ru-front-probe.timer`, sends three requests without credentials to
  `https://gipiti.ru` resolved to `127.0.0.1`, so they take the visitor's path
  (nginx, then Vercel):

  | front    | request                                                    | usual answer            |
  |----------|------------------------------------------------------------|-------------------------|
  | `upload` | `PUT /_blob-upload/u/probe/probe/probe.txt`                | 403 JSON from Blob API  |
  | `read`   | `GET /_blob-read/u/probe/probe/probe.txt`                  | 404 from the store      |
  | `voice`  | WebSocket upgrade to `/_ai-gateway/v4/ai/transcription-model` | 401 from the gateway |

  It writes `/var/lib/node_exporter/textfile/ru_fronts.prom`, read by
  node-exporter (`--collector.textfile.directory=/rootfs/var/lib/node_exporter/textfile`):
  `gipiti_ru_front_challenged{front}` (1 when the answer had
  `x-vercel-mitigated`), `gipiti_ru_front_probe_http_status{front}`,
  `gipiti_ru_front_probe_expected{front}` (the usual answer and no challenge)
  and `gipiti_ru_front_probe_last_run_timestamp_seconds`.
- Rules in `/opt/monitoring/prometheus/alerts.yml`, group `ru_fronts`:
  - `RuFrontVercelChallenge` (critical, at once): a probe was challenged.
  - `RuFrontUnexpectedAnswer` (warning, 10 min): another answer than the usual
    one without a challenge (5xx, timeout, Vercel changed its refusal).
  - `RuFrontProbeStale` (warning): the probe has not run for 10 minutes.
- Alertmanager sends them to the owner's Telegram (grouped every 5 minutes,
  repeated every 4 hours, and a RESOLVED message when it clears) through the bot
  `@gipiti_alerts_bot`, chat `273962514`.
- api.telegram.org answers the proxy over IPv6 only (IPv4 times out), and the
  Docker containers have no IPv6. So nginx's internal 8080 server (the one
  nginx-exporter reads, ufw opens it to the Docker networks only) relays
  `/telegram/` to api.telegram.org over IPv6, without an access log because the
  token is in the path, and Alertmanager's `telegram_configs` has
  `api_url: "http://host.docker.internal:8080/telegram"`. Until 2026-12-10 no
  alert of this server reached Telegram (that, and a dead bot token).
- To change the bot token: `ssh -t gipiti-proxy set-alertmanager-telegram-token`
  (asks without echo, checks the token and the chat against Telegram, writes it
  in place, sends a test alert). Delivery failures show in
  `docker logs alertmanager | grep -i notify`; `alertmanager_notifications_total`
  counts attempts, not deliveries.
- The nginx access log has a `vercel_mitigated` field
  (`$upstream_http_x_vercel_mitigated`), so the `vps-logs` tools show which
  visitor requests were challenged.
- The full list of this server's alerts, the traffic dashboard and the access-log
  fields are described in `ru-proxy-monitoring.md`.

With the upload and read blocks pointed at `gipiti.ru`, the usual answers stay
the same, and they now pass through the app's rewrite. The `upload` probe then
tells a broken route apart (the app's 404 is not the usual 403). The `read` probe
does not: the app's 404 and the store's 404 look alike to it.

The probe is about 4 300 tiny requests a day, which is small next to the
traffic of the fronts themselves. It also probes a front that the app does not
use at the moment: a challenge is on the address, so any of them shows it.

## When it fires

1. Check whether it is real:
   `curl -sI --resolve gipiti.ru:443:193.233.231.180 https://gipiti.ru/_blob-read/u/probe/probe/probe.txt | grep -i mitigated`.
2. Take the affected traffic off the front, so visitors go to Vercel directly
   (worse on MTS, but it works). In the app folder, for each variable that is
   set:
   `vercel env rm BLOB_UPLOAD_FRONT_URL --environment production`, likewise
   `BLOB_READ_FRONT_URL` and `VOICE_GATEWAY_FRONT_URL`, then
   `vercel redeploy <current production deployment> --environment production`.
   Pages rendered before the redeploy keep front URLs until reloaded.
3. Put the variables back after the alert has been RESOLVED for a while, one
   front at a time, and watch for a new alert.

With `upload.fallbackUrl` an upload whose front is challenged is retried and
ends on the store's own URL, which works on networks that do not cut it.

Do not try to make nginx look like a browser to get past the check: that is
evading Vercel's protection. The lasting fixes are a bypass for the proxy's
address on those hosts from Vercel support, or reading through a function of
the app.

## Install and undo

Installed with a one-off script run by the owner as root on the proxy; it backs
up `nginx.conf`, `alerts.yml` and `docker-compose.yml` to
`/root/backup-<date>-ru-front-alerts/` and ends with a test message to
Telegram. To undo: `systemctl disable --now ru-front-probe.timer`, delete the
two units, the script and `ru_fronts.prom`, put the three files back from the
backup, then `docker compose up -d node-exporter` in `/opt/monitoring`,
`docker kill -s HUP prometheus` and `nginx -t && systemctl reload nginx`.
