# Voice front for visitors in Russia

## What it is and why

Voice dictation opens a WebSocket from the browser straight to
`wss://ai-gateway.vercel.sh/v4/ai/transcription-model?ai-model-id=<model>`; the
single-use token rides the `Sec-WebSocket-Protocol` header. Some Russian mobile
networks (MTS) cut `ai-gateway.vercel.sh` by its name, so dictation fails while
the rest of the site works. Everything else these visitors do already goes
through our nginx reverse proxy in Russia (`193.233.231.180`, in front of
`gipiti.ru`). The voice front sends the socket the same way:
`wss://gipiti.ru/_ai-gateway/v4/ai/transcription-model`, which nginx forwards to
the gateway.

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
- nginx forwards that request, the upgrade and the query string to
  `https://ai-gateway.vercel.sh/v<N>/ai/transcription-model`. `Sec-WebSocket-Protocol`
  (the token) and `Origin` go through as they do on a direct connection.
  `Host` is replaced; `Cookie` and `Referer` are dropped.
- Only `GET` (and `HEAD`, which `limit_except GET` also allows) is accepted,
  and only that path shape is forwarded.
- nginx must not add the proxy identity headers (`x-gipiti-proxy-secret`,
  `x-gipiti-client-ip`). The location sets its own `proxy_set_header` list, and
  a location that has one inherits none from the `server` level, where
  `snippets/gipiti-proxy-identity.conf` is included. Keep it that way when
  editing.
- nginx checks the gateway's certificate (`proxy_ssl_verify on`): the token
  travels on that connection.

The configuration lives only on the server, in
`/etc/nginx/sites-enabled/gipiti.ru`. It is not in this repository.

```nginx
location ~ ^/_ai-gateway/(?<gw_path>v[0-9]+/ai/transcription-model)$ {
    limit_except GET { deny all; }
    set $gw_host "ai-gateway.vercel.sh";
    proxy_pass https://$gw_host/$gw_path$is_args$args;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;  proxy_ssl_name $gw_host;
    proxy_ssl_verify on;  proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
    # Own header list: server-level ones (proxy secret, visitor address) are not inherited.
    proxy_set_header Host $gw_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Cookie "";
    proxy_set_header Referer "";
    proxy_buffering off;
    proxy_read_timeout 300s;  proxy_send_timeout 300s;   # a recording is up to 180 s
}
```

Back up the file to `/root/backup-<date>-voice/` before editing, run `nginx -t`,
then reload.

## How to check it

```bash
curl --http1.1 -i --resolve gipiti.ru:443:193.233.231.180 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  "https://gipiti.ru/_ai-gateway/v4/ai/transcription-model"
```

Without a token the answer is the gateway's own refusal, not nginx's 404 or 403.
A `POST` to the same URL is a 403 from nginx. Order of a rollout: nginx and this
check first, then the Vercel variable, then the merge.

## How to turn it off

Remove `VOICE_GATEWAY_FRONT_URL` in Vercel and redeploy, or use Instant
Rollback. New dictations then go to the gateway directly. The nginx location may
stay.

## Limits to know

- The location forwards a socket with any gateway token, not only ours: the
  host, the method and the path shape are fixed and the per-address limits of
  the server block apply.
- A visitor from Russia whose resolver returns Vercel's address (about one in
  eight in a 2026-12-07 measurement) never passes the proxy, gets no
  `gatewayBaseUrl` and fails as before on a network that cuts the gateway.
- A socket to the front that reaches Vercel instead of the proxy (the DNS answer
  changed between the two requests) gets the app's 404 and fails to connect; the
  client retries once with a new session.
- The gateway sees the VPS address, not the visitor's.
- All Russian dictation sockets now reach the gateway from one VPS address, so
  any per-IP handshake limit of the gateway is shared by them; watch
  `failureStage: connect` and the nginx `101` count.
- Dictation stays behind the `isVoiceInputEnabled` flag.

## What to watch

- The server log `[voice] start`: `via` is `front` or `direct`.
- The nginx access log for `/_ai-gateway/`: `101` for a socket that upgraded.
- The client log entries `Voice dictation failed` with `failureStage: connect`:
  they should not grow after the switch.
- `pnpm test:ru-smoke` writes `gatewaySocketTarget` (`front` or `direct`) to
  `voice.json`.
