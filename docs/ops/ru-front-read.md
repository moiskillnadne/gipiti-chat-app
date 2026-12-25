# Blob read front for visitors in Russia

## What it is and why

Files of our Blob store (chat attachments, generated images and video, project
files) are read by the browser from `https://<store>.public.blob.vercel-storage.com/...`.
A 2026-12-09 smoke run on MTS showed that host breaks for anything but tiny
files: a 3 MB PNG got `ERR_CONNECTION_CLOSED` and no answer in 180 s, and the
composer's preview never decoded. Uploads already go through our nginx reverse
proxy in Russia (`193.233.231.180`, in front of `gipiti.ru`). The read front
sends reads the same way: `https://gipiti.ru/_blob-read/<pathname>`, which nginx
forwards to our own site on Vercel, and Vercel rewrites to the store's public
host (`/api/v1/blob-front/read/<pathname>`, `lib/blob/blob-front-routing.ts`; the
host is derived from `BLOB_READ_WRITE_TOKEN` at build time, and there is no rule
without a token).

**Rollout state (2026-12-25): reads have NOT gone through the proxy since
2026-12-09.** `BLOB_READ_FRONT_URL` is not set in production, so the browser
reads the store directly. The nginx block below is not installed yet either (the
server has the earlier one, which forwards straight to the store's host). Order:
the app with the route in production, then nginx and the checks below, then the
variable and a redeploy.

The app chooses the front only when both hold: the page request reached Vercel
through the proxy (`isFromTrustedProxy`, the platform address is in
`TRUSTED_PROXY_IPS`), and `BLOB_READ_FRONT_URL` is set (production:
`https://gipiti.ru/_blob-read`). `app/(chat)/layout.tsx` then gives
`BlobReadProvider` the store's host (`resolveOwnBlobHost()`, from
`BLOB_READ_WRITE_TOKEN`) and the front URL. Components call `useBlobReadUrl()`
only where a URL becomes a `src`, an `href` or a browser `fetch`; a URL of our
store becomes `<front><pathname><search>`, any other URL is untouched. Stored
URLs, React keys, comparisons and everything sent back to the server (a chat
turn's attachments are checked against the store host) keep the original URL.

## Contract between the app and nginx

- The browser requests `GET <front>/<pathname>[?query]`, with `Range` for video
  and resumed downloads (`Range` is forwarded as an ordinary request header).
- nginx forwards it to Vercel (`cname.vercel-dns-016.com`, `Host: gipiti.ru`,
  `x-gipiti-front: 1`) under `/api/v1/blob-front/read/`, and streams the answer
  back, status and headers included. `Cookie` and `Referer` are dropped.
- The route matches only with that header; without it the request gets the v1
  404. It is not a secret: a plain link or navigation cannot set a header, so a
  stored HTML or SVG file cannot be opened on our origin next to the session
  cookie.
- Only `GET` (and `HEAD`, which `limit_except GET` also allows) is accepted. The
  store host is fixed by the route: a URL of another store is not served.
- nginx must not add the proxy identity headers (`x-gipiti-proxy-secret`,
  `x-gipiti-client-ip`). The location sets its own `proxy_set_header` list, and
  a location that has one inherits none from the `server` level, where
  `snippets/gipiti-proxy-identity.conf` is included. Keep it that way.
- nginx checks Vercel's certificate for `gipiti.ru` (`proxy_ssl_verify on`).

The configuration lives only on the server, in
`/etc/nginx/sites-enabled/gipiti.ru`. It is not in this repository.

```nginx
# The route behind the two blob fronts is for nginx itself (the same block as in
# `ru-front-upload.md`, added once). Without it a request for it through the
# proxy would hit the ordinary site location, which carries the identity secret
# and the visitor's cookies on to the store.
location ^~ /api/v1/blob-front/ {
    return 404;
}

location ^~ /_blob-read/ {
    limit_except GET { deny all; }

    set $backend "cname.vercel-dns-016.com";
    set $blob_read_path "";
    if ($request_uri ~ ^/_blob-read(/[^?]*)) {
        set $blob_read_path $1;
    }
    proxy_pass https://$backend/api/v1/blob-front/read$blob_read_path$is_args$args;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;
    proxy_ssl_name gipiti.ru;
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;

    proxy_set_header Host gipiti.ru;
    proxy_set_header x-gipiti-front "1";
    proxy_set_header Connection "";
    proxy_set_header Cookie "";
    proxy_set_header Referer "";

    # These files are now served from gipiti.ru itself, next to the
    # session cookie: no script may run in them (an SVG or HTML blob
    # would otherwise run with the user's session), no type sniffing,
    # and the store may not set cookies on our domain.
    proxy_hide_header Set-Cookie;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Content-Security-Policy "script-src 'none'; object-src 'none'; base-uri 'none'" always;

    # Stream to the browser instead of copying every video to temp files.
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 300s;
}
```

What differs from a bare proxy, and why:

- The path is taken from `$request_uri`, so Vercel gets it exactly as the
  browser encoded it (no decode and re-encode by nginx).
- These files are now served from `gipiti.ru`, next to the session cookie, and
  the v1 CSRF guard trusts same-origin. A script-capable blob (SVG, HTML) must
  not run with the user's session, hence `Content-Security-Policy: script-src
  'none'; object-src 'none'; base-uri 'none'` and `X-Content-Type-Options:
  nosniff`, and `proxy_hide_header Set-Cookie` so the store cannot set cookies
  on our domain.
- `proxy_buffering off` streams to the browser instead of copying every video
  to a temp file.

Back up the file to `/root/backup-<date>-read/` before editing, run `nginx -t`,
then reload.

## How to check it

```bash
URL="u/<userId>/<uploadId>/<name>"   # a real pathname of an uploaded file
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" \
  --resolve gipiti.ru:443:193.233.231.180 "https://gipiti.ru/_blob-read/$URL"
curl -s -o /dev/null -w "%{http_code}\n" -H "Range: bytes=0-99" \
  --resolve gipiti.ru:443:193.233.231.180 "https://gipiti.ru/_blob-read/$URL"
curl -s -o /dev/null -w "%{http_code}\n" -X PUT \
  --resolve gipiti.ru:443:193.233.231.180 "https://gipiti.ru/_blob-read/$URL"
```

Expected: `200` with the file's size, `206`, `403`. Also try a name with spaces
or Cyrillic letters, percent-encoded.

Before the switch, check the route on Vercel itself (from the proxy server, where
`gipiti.ru` would otherwise resolve to the proxy): the same file is `200` with
the header and the app's `404` without it.

```bash
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" \
  --connect-to gipiti.ru:443:cname.vercel-dns-016.com:443 \
  -H "x-gipiti-front: 1" "https://gipiti.ru/api/v1/blob-front/read/$URL"
curl -s -o /dev/null -w "%{http_code}\n" \
  --connect-to gipiti.ru:443:cname.vercel-dns-016.com:443 \
  "https://gipiti.ru/api/v1/blob-front/read/$URL"
```

Headers check: `curl -sI --resolve gipiti.ru:443:193.233.231.180
"https://gipiti.ru/_blob-read/$URL"` must show `x-content-type-options: nosniff`
and the `content-security-policy` above, and no `set-cookie`. Then open a PDF
through the front in a browser: it must still open in the built-in viewer (the
CSP has no `frame-src`/`default-src`, so the viewer is not blocked). A path that is not in our
store answers the store's 404.

## How to turn it off

Remove `BLOB_READ_FRONT_URL` in Vercel and redeploy, or use Instant Rollback.
Pages then use the store's URLs directly. The nginx location may stay.

## Limits to know

- No cache on the VPS: files are not stored there, and every read is forwarded
  to Vercel. All read traffic of visitors behind the proxy counts against the VPS
  link and against Vercel's traffic; watch both the first week.
- There is no fallback for reads: if the route breaks, turn the variable off.
- The per-address limits of the nginx server block apply to these paths too, but
  only through the proxy: a direct request to Vercel with the public header
  skips them.
- A visitor from Russia whose resolver returns Vercel's address (about one in
  eight in a 2026-12-07 measurement) never passes the proxy and keeps the direct
  read, as with uploads.
- A URL of another store is not served: the host is fixed in the location.
- A page rendered for a visitor behind the proxy that is then read by a request
  reaching Vercel instead (the DNS answer changed) gets the app's 404 for the
  file; a reload fixes it.
- Files of the store opened outside the chat layout keep the direct URL.
- Links to store files written in markdown (`[text](url)`) are not rewritten:
  Streamdown renders links with its own safety handling and overriding it was
  not trivial. Only markdown images are. Such links keep the direct URL.

## What to watch

- The nginx access log for `/_blob-read/`: `200` and `206`, few `404`.
- Client reports of images that do not load on mobile networks.
- `pnpm test:ru-smoke` writes `frontReadBack` beside `blobReadBack` to
  `upload.json`.
