# Blob read front for visitors in Russia

## What it is and why

Files of our Blob store (chat attachments, generated images and video, project
files) are read by the browser from `https://<store>.public.blob.vercel-storage.com/...`.
A 2026-12-09 smoke run on MTS showed that host breaks for anything but tiny
files: a 3 MB PNG got `ERR_CONNECTION_CLOSED` and no answer in 180 s, and the
composer's preview never decoded. Uploads already go through our nginx reverse
proxy in Russia (`193.233.231.180`, in front of `gipiti.ru`). The read front
sends reads the same way: `https://gipiti.ru/_blob-read/<pathname>`, which nginx
forwards to the store's public host.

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
- nginx forwards it to `https://<store host>/<pathname>` and streams the answer
  back, status and headers included. `Host` is replaced; `Cookie` and `Referer`
  are dropped.
- Only `GET` (and `HEAD`, which `limit_except GET` also allows) is accepted. The
  store host is fixed in the config: a URL of another store is not served.
- nginx must not add the proxy identity headers (`x-gipiti-proxy-secret`,
  `x-gipiti-client-ip`). The location sets its own `proxy_set_header` list, and
  a location that has one inherits none from the `server` level, where
  `snippets/gipiti-proxy-identity.conf` is included. Keep it that way.
- nginx checks the store's certificate (`proxy_ssl_verify on`).

The configuration lives only on the server, in
`/etc/nginx/sites-enabled/gipiti.ru`. It is not in this repository. The store
host is the value of `resolveOwnBlobHost()` in production.

```nginx
location ^~ /_blob-read/ {
    limit_except GET { deny all; }

    set $blob_read_host "rfhyeae0gkquwzvn.public.blob.vercel-storage.com";
    set $blob_read_path "";
    if ($request_uri ~ ^/_blob-read(/[^?]*)) {
        set $blob_read_path $1;
    }
    proxy_pass https://$blob_read_host$blob_read_path$is_args$args;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;
    proxy_ssl_name $blob_read_host;
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;

    proxy_set_header Host $blob_read_host;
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

- The path is taken from `$request_uri`, so the store gets it exactly as the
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

Expected: `200` with the file's size, `206`, `403`.

Headers check: `curl -sI --resolve gipiti.ru:443:193.233.231.180
"https://gipiti.ru/_blob-read/$URL"` must show `x-content-type-options: nosniff`
and the `content-security-policy` above, and no `set-cookie`. Then open a PDF
through the front in a browser: it must still open in the built-in viewer (the
CSP has no `frame-src`/`default-src`, so the viewer is not blocked). A path that is not in our
store answers the store's 404. Order of a rollout: nginx and this check first,
then the Vercel variable, then the merge.

## How to turn it off

Remove `BLOB_READ_FRONT_URL` in Vercel and redeploy, or use Instant Rollback.
Pages then use the store's URLs directly. The nginx location may stay.

## Limits to know

- No cache: files are not stored on the VPS, and every read is forwarded to the
  store. All read traffic of visitors behind the proxy counts against the VPS
  link; watch it the first week.
- The per-address limits of the nginx server block apply to these paths too.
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
