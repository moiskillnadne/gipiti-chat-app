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
  that is not `v<N>` and for any model but the dictation's. Only `ai-model-id`
  of the query goes on. No cookies, `Origin` or proxy headers go on. There is
  no auth of its own: the gateway refuses a socket without a valid token.
- Limits: 2 MB of frames queued while the gateway socket opens (close 1009
  beyond), 200 s per socket, `maxDuration` 300 s. A gateway that does not
  accept the handshake closes the browser's socket with 1011. One log line per
  socket, `[voice] relay`: duration, bytes and frames each way, close code, who
  closed, whether the gateway opened.

**The nginx switch to this road is a rollout step that is not done yet** (see
"Rollout"). Until it is, the server keeps the previous location, which the app
works with just the same.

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

The recording of the fallback goes through the site's ordinary location: it is
up to 4.4 MB, so `client_max_body_size` there must be at least `5m` for the
path `/api/v1/voice-sessions/<id>/transcription` (nginx's default is `1m`,
about 40 seconds of audio). Check it on the server and raise it if needed.

## Rollout

1. Deploy the app. Nothing changes for the socket: nginx still goes to the
   gateway.
2. From the proxy, check that the relay answers: the command below with the
   header `x-gipiti-front: 1` against
   `https://gipiti.ru/api/v1/voice-front/v4/ai/transcription-model?ai-model-id=microsoft/mai-transcribe-2-streaming`
   must answer `101` (the relay then closes with 1011, having no token).
3. Back up the nginx file to `/root/backup-<date>-voice/`, put the block above
   in, check `client_max_body_size`, `nginx -t`, reload.
4. Change the voice probe of `ru-front-alerts.md`: it upgrades without a query
   and expects the gateway's `401`, which the relay answers with `404`. Add
   `?ai-model-id=microsoft/mai-transcribe-2-streaming` and expect `101`, or
   `RuFrontUnexpectedAnswer` fires after 10 minutes.

To undo step 3, restore the file and reload.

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
- Dictation stays behind the `isVoiceInputEnabled` flag.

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
