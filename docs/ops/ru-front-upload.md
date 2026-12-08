# Upload front for visitors in Russia

## What it is and why

A browser uploads a file by sending a `PUT` with the bytes straight to
`https://blob.vercel-storage.com/<pathname>`. Some Russian mobile networks (MTS)
cut that host by its name right after the TLS handshake, so the upload fails
while the rest of the site works. Everything else these visitors do already goes
through our nginx reverse proxy in Russia (`193.233.231.180`, in front of
`gipiti.ru`), and that path works. The upload front sends the bytes the same
way: `PUT https://gipiti.ru/_blob-upload/<pathname>`, which nginx forwards to the
store.

The app chooses the front only when both hold: the request to `POST
/api/v1/uploads` reached Vercel through the proxy (`isFromTrustedProxy`, the
platform address is in `TRUSTED_PROXY_IPS`), and `BLOB_UPLOAD_FRONT_URL` is set
(production: `https://gipiti.ru/_blob-upload`). Otherwise `upload.url` is the
store's own URL, as before. The token, `upload.headers`, `upload.method`, the
pathname, `complete` and the cron do not change.

## Contract between the app and nginx

- The app sends `PUT <front>/<pathname>` with the headers the store needs
  (`authorization`, `x-api-version`, `x-content-type`).
- nginx forwards the method, the path after `/_blob-upload/`, the body and the
  browser's request headers to `https://blob.vercel-storage.com/<pathname>`. It
  replaces `Host` and drops `Cookie` and `Referer`; everything else the browser
  sends (`Origin`, `User-Agent`, ...) goes through, as it does on a direct
  upload. The query string is not forwarded.
- nginx must not retry: the store lets a pathname be written once.
- nginx must not add the proxy identity headers (`x-gipiti-proxy-secret`,
  `x-gipiti-client-ip`). The location sets its own `proxy_set_header` list, and
  a location that has one inherits none from the `server` level, where
  `snippets/gipiti-proxy-identity.conf` is included. Keep it that way when
  editing.
- nginx checks the store's certificate (`proxy_ssl_verify on`): the upload token
  and the file's bytes travel on that connection.

The configuration lives only on the server, in
`/etc/nginx/sites-enabled/gipiti.ru`. It is not in this repository.

```nginx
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

    set $blob_api "blob.vercel-storage.com";
    proxy_pass https://$blob_api/$blob_path;
    proxy_ssl_server_name on;
    proxy_ssl_name $blob_api;
    # nginx does not check an upstream certificate unless told to.
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;

    # Its own header set, so the server-level ones (the proxy secret and the
    # visitor's address) are not inherited; cookies and Referer are dropped.
    proxy_set_header Host $blob_api;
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

## How to check it

```bash
curl --resolve gipiti.ru:443:193.233.231.180 -X PUT \
  https://gipiti.ru/_blob-upload/u/a/b/x.png
```

The store answers with its JSON refusal (no token). A `GET` to the same URL is a
403 from nginx.

## How to turn it off

Remove `BLOB_UPLOAD_FRONT_URL` in Vercel and redeploy, or use Instant Rollback.
New uploads then go to the store directly. The nginx location may stay.

## Limits to know

- The location forwards a `PUT` with any Blob client token, not only one of our
  store: the host, the method and the path shape are fixed, the size is capped
  at 26 MB and the per-address limits of the server block apply. It is not
  tied to our store id on purpose: a new store or a new token format would
  otherwise break every upload from Russia with a 403 nobody sees.
- A visitor from Russia whose resolver returns Vercel's address (about one in
  eight in a 2026-12-07 measurement) never passes the proxy, gets the store's
  own URL and fails as before on a network that cuts it. The log entry's
  `target: "store"` counts them. The next step for them is a dedicated host
  that always resolves to the proxy.
- A `PUT` to the front that reaches Vercel instead of the proxy (the DNS answer
  changed between the two requests) gets the app's 404, and `complete` answers
  409. The client does not retry the `PUT`.

## What to watch

- The nginx access log for `/_blob-upload/`: status codes and body sizes.
- The client log entry "Upload failed: the store did not take the file": its
  `target` field is `same_origin` for a PUT sent to the front and `store` for a
  PUT sent to the store's own host.
