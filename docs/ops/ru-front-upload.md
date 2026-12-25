# Upload front for visitors in Russia

## What it is and why

A browser uploads a file by sending a `PUT` with the bytes straight to
`https://blob.vercel-storage.com/<pathname>`. Some Russian mobile networks (MTS)
cut that host by its name right after the TLS handshake, so the upload fails
while the rest of the site works. Everything else these visitors do already goes
through our nginx reverse proxy in Russia (`193.233.231.180`, in front of
`gipiti.ru`), and that path works. The upload front sends the bytes the same
way: `PUT https://gipiti.ru/_blob-upload/<pathname>`, which nginx forwards to our
own site on Vercel, and Vercel rewrites it to the store:

```
browser -> nginx (Russia) -> gipiti.ru/api/v1/blob-front/upload/<pathname> (Vercel)
        -> blob.vercel-storage.com/<pathname>
```

**Rollout state (2026-12-25): nginx is not switched yet.** The config below is the
target. The server still runs the earlier block, which forwards straight to
`blob.vercel-storage.com`; Vercel's bot protection has challenged the server's
requests there (three windows of about 14 minutes in five days). Our firewall
bypass for the server's address covers `gipiti.ru`, not the store's hosts.
Switching nginx is a manual step taken after the app with the route is in
production.

The app chooses the front only when both hold: the request to `POST
/api/v1/uploads` reached Vercel through the proxy (`isFromTrustedProxy`, the
platform address is in `TRUSTED_PROXY_IPS`), and `BLOB_UPLOAD_FRONT_URL` is set
(production: `https://gipiti.ru/_blob-upload`). Otherwise `upload.url` is the
store's own URL, as before. With the front, the answer also carries
`upload.fallbackUrl`, the store's own URL for the same pathname. The token,
`upload.headers`, `upload.method`, the pathname, `complete` and the cron do not
change.

## The route on Vercel

`lib/blob/blob-front-routing.ts` adds `beforeFiles` rewrites in `next.config.ts`:

- `/api/v1/blob-front/upload/u/<user>/<upload>/<name>` goes to
  `https://blob.vercel-storage.com/u/<user>/<upload>/<name>`, only for the path
  shape the app signs;
- `/api/v1/blob-front/read/<path>` goes to the public host of our store (see
  `ru-front-read.md`).

Both rules match only with the header `x-gipiti-front: 1`, which nginx sets.
Without it the request gets the v1 404. The header is not a secret: a plain link
or navigation cannot set it, so a stored HTML or SVG file cannot be opened on
our origin next to the session cookie, and a followed link never sends the
browser's cookies to the store. `/api/v1/` is covered by the firewall bypass and
does not pass through `proxy.ts`.

## The client

`client/shared/api/put-upload-bytes.ts`. When the answer has `fallbackUrl`, a
`PUT` is tried up to three times: the front, the front again after 1 s, then
`fallbackUrl` (cut after 90 s, because a network that blocks the store may just
hang). It is repeated after a network error and after 403, 404, 408, 429 and
5xx; never after another 4xx, a timeout or an abort, and no repeat starts after
`expiresAt`. The store refuses a second write to a pathname and `complete`
decides what happened. Without `fallbackUrl` there is exactly one `PUT`.

## Contract between the app and nginx

- The app sends `PUT <front>/<pathname>` with the headers the store needs
  (`authorization`, `x-api-version`, `x-content-type`).
- nginx forwards the method, the path after `/_blob-upload/` (under
  `/api/v1/blob-front/upload/`), the body and the browser's request headers to
  Vercel. It connects to `cname.vercel-dns-016.com` with `Host: gipiti.ru`, adds
  `x-gipiti-front: 1` and drops `Cookie` and `Referer`; everything else the
  browser sends (`Origin`, `User-Agent`, ...) goes through. The query string is
  not forwarded.
- nginx must not retry: the store lets a pathname be written once.
- nginx must not add the proxy identity headers (`x-gipiti-proxy-secret`,
  `x-gipiti-client-ip`). The location sets its own `proxy_set_header` list, and
  a location that has one inherits none from the `server` level, where
  `snippets/gipiti-proxy-identity.conf` is included. Keep it that way when
  editing.
- nginx checks Vercel's certificate for `gipiti.ru` (`proxy_ssl_verify on`): the
  upload token and the file's bytes travel on that connection.

The configuration lives only on the server, in
`/etc/nginx/sites-enabled/gipiti.ru`. It is not in this repository.

```nginx
# The route behind the two blob fronts is for nginx itself. Without this a
# request for it through the proxy would hit the ordinary site location, which
# carries the identity secret and the visitor's cookies on to the store.
location ^~ /api/v1/blob-front/ {
    return 404;
}

# File uploads of visitors behind this proxy: the browser PUTs the bytes here
# instead of blob.vercel-storage.com, which some Russian mobile networks cut.
# Only the pathnames the app signs (u/<user>/<upload>/<name>) are forwarded.
location ~ ^/_blob-upload/(?<blob_path>u/[A-Za-z0-9-]+/[A-Za-z0-9-]+/[A-Za-z0-9._-]+)$ {
    limit_except PUT OPTIONS { deny all; }
    client_max_body_size 26m;
    client_body_timeout 60s;
    # Without request buffering nginx offers an HTTP/2 client a receive
    # window of this size, so the default 16k caps an upload at 16k per
    # round trip (2 Mbit/s at 60 ms).
    client_body_buffer_size 1m;

    # A variable, as in the site's own locations: the name is resolved at
    # request time.
    set $backend "cname.vercel-dns-016.com";
    proxy_pass https://$backend/api/v1/blob-front/upload/$blob_path;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;
    proxy_ssl_name gipiti.ru;
    # nginx does not check an upstream certificate unless told to.
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;

    # Its own header set, so the server-level ones (the proxy secret and the
    # visitor's address) are not inherited; cookies and Referer are dropped.
    proxy_set_header Host gipiti.ru;
    proxy_set_header x-gipiti-front "1";
    proxy_set_header Connection "";
    proxy_set_header Cookie "";
    proxy_set_header Referer "";

    proxy_request_buffering off;
    proxy_buffering off;
    proxy_next_upstream off;
    proxy_send_timeout 600s;
    proxy_read_timeout 600s;
}
```

`client_body_buffer_size` matters for speed. With `proxy_request_buffering off`
nginx gives an HTTP/2 client a receive window as large as that buffer. With the
default 16k a 9.5 MB file took 39 s from a client 60 ms away (2 Mbit/s on a
14 Mbit/s link); with `1m` it took 6 s, and a 24.5 MB file 12 s (measured
2026-12-08).

Back up the file before editing, run `nginx -t`, then reload.

## How to check it

The route on Vercel, before nginx is switched (from the proxy server). The
request must go to Vercel, not to the proxy that `gipiti.ru` resolves to for
Russia:

```bash
curl --connect-to gipiti.ru:443:cname.vercel-dns-016.com:443 -X PUT \
  -H "x-gipiti-front: 1" https://gipiti.ru/api/v1/blob-front/upload/u/a/b/x.png
curl --connect-to gipiti.ru:443:cname.vercel-dns-016.com:443 -X PUT \
  https://gipiti.ru/api/v1/blob-front/upload/u/a/b/x.png
```

The first answers with the store's JSON refusal (no token), the second with the
app's 404.

The whole path, after nginx is switched:

```bash
curl --resolve gipiti.ru:443:193.233.231.180 -X PUT \
  https://gipiti.ru/_blob-upload/u/a/b/x.png
```

The store answers with its JSON refusal. A `GET` to the same URL is a 403 from
nginx, and `https://gipiti.ru/api/v1/blob-front/...` through the proxy is
nginx's 404.

## How to turn it off

To undo the nginx switch, restore the backed-up file and reload. To take uploads
off the front, remove `BLOB_UPLOAD_FRONT_URL` in Vercel and redeploy, or use
Instant Rollback. New uploads then go to the store directly. The nginx location
may stay.

## Limits to know

- The route forwards a `PUT` with any Blob client token, not only one of our
  store: only the host and the path shape are fixed. It is not tied to our store
  id on purpose: a new store or a new token format would otherwise break every
  upload from Russia with a 403 nobody sees.
- nginx's 26 MB cap, its method limit and its per-address limits apply only to
  requests through the proxy. A direct request to Vercel with the public header
  skips them; it still needs a valid Blob client token to write, and the token
  carries its own size cap.
- A visitor from Russia whose resolver returns Vercel's address (about one in
  eight in a 2026-12-07 measurement) never passes the proxy, gets the store's
  own URL and fails as before on a network that cuts it. The log entry's
  `target: "store"` counts them. The next step for them is a dedicated host
  that always resolves to the proxy.
- A `PUT` to the front that reaches Vercel instead of the proxy (the DNS answer
  changed between the two requests) has no `x-gipiti-front` header and gets the
  app's 404. The client repeats it and ends on `fallbackUrl`.
- The bytes cross Vercel twice as traffic (in and out).

## What to watch

- The nginx access log for `/_blob-upload/`: status codes, body sizes and
  `vercel_mitigated`.
- The client log entry "Upload failed: the store did not take the file": `target`
  says where the last attempt went (`same_origin` for this site, `store` for the
  store's own host), `attempts` how many were made.
