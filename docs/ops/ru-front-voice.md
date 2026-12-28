# Voice front for visitors in Russia

## What it is and why

Voice dictation opens a WebSocket from the browser to
`wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=<model>`; the
single-use token rides the `Sec-WebSocket-Protocol` header. Some Russian mobile
networks (MTS) cut `ai-gateway.vercel.sh` by its name, so dictation fails while
the rest of the site works. Everything else these visitors do already goes
through our nginx reverse proxy in Russia (`193.233.231.180`, in front of
`gipiti.ru`), so the socket goes the same way:
`wss://gipiti.ru/_ai-gateway/v4/ai/transcription-model`.

Until 2026-12-25 nginx forwarded that socket straight to the gateway. Our
firewall bypass does not cover the gateway's host, so Vercel blocked the proxy
from time to time. The new road is **browser → nginx → a function on
`gipiti.ru` → AI Gateway**:

- `app/api/v1/voice-front/[version]/ai/transcription-model` takes the socket
  and `server/integrations/gateway-stt/voice-relay.ts` passes every frame both
  ways, unchanged, to the gateway with the subprotocols the browser offered
  (they carry the token).
- It answers 404 without the header `x-gipiti-front: 1`, for a path version
  that is not `v<N>` and for any model but the dictation's, and 426 to a
  request that asks for no WebSocket upgrade. Only `ai-model-id`
  of the query goes on. No cookies, `Origin` or proxy headers go on. There is
  no auth of its own: the gateway refuses a socket without a valid token.
- Limits: 2 MB of frames queued while the gateway socket opens (close 1009
  beyond, and also when the open gateway socket holds more than 2 MB unsent), 200 s per socket, `maxDuration` 300 s. A gateway that does not
  accept the handshake closes the browser's socket with 1011. One log line per
  socket, `[voice] relay`: duration, bytes and frames each way, close code, who
  closed, whether the gateway opened.

**Rollout state: live since 2026-12-25** (nginx and the `voice` probe). The
previous block, which forwarded straight to the gateway, and the previous probe
script are in `/root/backup-20261225-voice-front/` on the server. Dictation has
been on for everyone since 2026-12-25 (20:12 UTC) and the code no longer reads
its flag. To turn it off, roll back the deployment **and** set
`isVoiceInputEnabled` to off in Vercel (the older version reads the flag, which
is still on). Without a rollback, removing both speech keys
(`AI_GATEWAY_STT_API_KEY` and `AI_GATEWAY_API_KEY`) makes the start answer 403
`voice_unavailable`; the microphone button stays. Archive the flag only when a
rollback past that release is no longer expected.

When the socket cannot be used at all, the client records on and, after the
stop, sends the whole recording to
`POST /api/v1/voice-sessions/{sessionId}/transcription`, an ordinary request.

The app chooses the front only when both hold: the request to `POST
/api/v1/voice-sessions` reached Vercel through the proxy (`isFromTrustedProxy`,
the platform address is in `TRUSTED_PROXY_IPS`), and `VOICE_GATEWAY_FRONT_URL`
is set (production: `https://gipiti.ru/_ai-gateway`). Then the answer carries
`gatewayBaseUrl` (`https://gipiti.ru/_ai-gateway/v4/ai`) and the client passes it
to `createGateway({ baseURL })`. Otherwise the key is absent from the answer and
the client uses the SDK's default gateway, as before. The token, the model, the
reservation and `finish` do not change.

The path's version (`v4`) is not written in the app: the server takes it from
the URL the SDK minted the token for. That URL is built locally by the server's
`getToken`, and within one deploy the server and the client run the same SDK
bundle. A tab opened before a deploy that changes the SDK's path version would
get the new version's path; the nginx regex accepts any `v[0-9]+`.

## Contract between the app and nginx

- The browser opens `GET <front>/v<N>/ai/transcription-model?ai-model-id=<model>`
  with an `Upgrade: websocket` header and the token in `Sec-WebSocket-Protocol`.
- nginx forwards that request, the upgrade and the query string to the site's
  Vercel address as
  `/api/v1/voice-front/v<N>/ai/transcription-model`, with `Host: gipiti.ru`,
  TLS name `gipiti.ru` (verified) and `x-gipiti-front: 1`.
  `Sec-WebSocket-Protocol` goes through. `Cookie` and `Referer` are dropped.
- Only `GET` (and `HEAD`, which `limit_except GET` also allows) is accepted,
  and only that path shape is forwarded.
- nginx must not add the proxy identity headers (`x-gipiti-proxy-secret`,
  `x-gipiti-client-ip`). The location sets its own `proxy_set_header` list, and
  a location that has one inherits none from the `server` level, where
  `snippets/gipiti-proxy-identity.conf` is included. Keep it that way when
  editing.
- The firewall's bypass rule for `/api/v1/` covers the relay's path.

The configuration lives only on the server, in
`/etc/nginx/sites-enabled/gipiti.ru`. It is not in this repository.

```nginx
location ~ ^/_ai-gateway/(?<gw_version>v[0-9]+)/ai/transcription-model$ {
    limit_except GET { deny all; }
    set $backend "https://cname.vercel-dns-016.com";
    proxy_pass $backend/api/v1/voice-front/$gw_version/ai/transcription-model$is_args$args;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;  proxy_ssl_name gipiti.ru;
    proxy_ssl_verify on;  proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
    # Own header list: server-level ones (proxy secret, visitor address) are not inherited.
    proxy_set_header Host gipiti.ru;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header x-gipiti-front "1";
    proxy_set_header Cookie "";
    proxy_set_header Referer "";
    proxy_buffering off;
    proxy_read_timeout 300s;  proxy_send_timeout 300s;   # a recording is up to 180 s
}
```

The recording of the fallback (up to 4.4 MB) goes through the site's ordinary
location. The server block already allows 50m (`client_max_body_size`), and
`resolver` is set at the top of the file, so neither needs a change.

## Rollout

1. Deploy the app. Nothing changes for the socket: nginx still goes to the
   gateway.
2. From the proxy, check the relay past nginx, on Vercel's address:

   ```bash
   curl --http1.1 -i -m 15 \
     --connect-to gipiti.ru:443:cname.vercel-dns-016.com:443 \
     -H "x-gipiti-front: 1" \
     -H "Connection: Upgrade" -H "Upgrade: websocket" \
     -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
     "https://gipiti.ru/api/v1/voice-front/v4/ai/transcription-model?ai-model-id=microsoft/mai-transcribe-2-streaming"
   ```

   It must answer `101 Switching Protocols`. The relay then closes the socket
   with 1011 (there is no token), but curl does not answer a close frame, so it
   may sit until `-m 15` and exit with 28: the status line is what counts.
   Without the four upgrade headers the answer must be `426`.
3. Back up the nginx file to `/root/backup-<date>-voice/`, put the block above
   in, `nginx -t`, reload.
4. In `/usr/local/bin/ru-front-probe.sh`, replace the `probe voice 401 ...`
   line (its upgrade headers and token-less URL go) with:

   ```bash
   probe voice 426 --http1.1 "https://${SITE}/_ai-gateway/v4/ai/transcription-model?ai-model-id=microsoft/mai-transcribe-2-streaming"
   ```

   A plain `GET` with the dictation's model gets the relay's own `426`. That
   proves nginx reaches Vercel and sends `x-gipiti-front` (without it the
   answer is 404), and a challenge still shows as `403`. It ends at once, opens
   no socket and calls no gateway. An upgrade instead would answer `101` and
   hold curl for up to its 15 s every minute; a wrong model's `404` would not
   show that the header is sent. The upgrade headers through nginx are checked
   once, by the command under "How to check it". Without this change
   `RuFrontUnexpectedAnswer` fires 10 minutes after the switch.

To undo step 3, restore the file and reload, and put the probe line back.

## How to check it

```bash
curl --http1.1 -i --resolve gipiti.ru:443:193.233.231.180 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  "https://gipiti.ru/_ai-gateway/v4/ai/transcription-model?ai-model-id=microsoft/mai-transcribe-2-streaming"
```

Without a token the answer is `101` followed by a close with code 1011 through
the relay (before the nginx switch, the gateway's own refusal), not nginx's 404
or 403. A `POST` to the same URL is a 403 from nginx.

## How to turn it off

Remove `VOICE_GATEWAY_FRONT_URL` in Vercel and redeploy, or use Instant
Rollback. New dictations then go to the gateway directly. The nginx location may
stay.

## Limits to know

- The relay forwards a socket with any gateway token, not only ours: the host,
  the path shape and the model are fixed and the per-address limits of the
  server block apply. Anyone can send `x-gipiti-front: 1` to `gipiti.ru`
  directly.
- A visitor from Russia whose resolver returns Vercel's address (about one in
  eight in a 2026-12-07 measurement) never passes the proxy, gets no
  `gatewayBaseUrl` and connects to the gateway directly; on a network that cuts
  it, the fallback takes over (the text appears after the stop).
- A socket to the front that reaches Vercel instead of the proxy (the DNS answer
  changed between the two requests) gets the app's 404 and fails to connect; the
  client retries once with a new session, then falls back.
- The gateway sees a Vercel function's address, not the visitor's or the VPS's.

## What to watch

- The server log `[voice] start`: `via` is `front` or `direct`.
- `[voice] relay`: `isUpstreamOpened: false` is a gateway that refused or did
  not answer.
- `[voice] transcription`: how often the fallback runs, and its `outcome`.
- The nginx access log for `/_ai-gateway/`: `101` for a socket that upgraded.
- The client log entries `Voice dictation ended` and `Voice dictation failed`:
  `usedFallback`, `fallbackCause`, `fallbackOutcome`.
- `pnpm test:ru-smoke` writes `gatewaySocketTarget` (`front` or `direct`) to
  `voice.json`.
