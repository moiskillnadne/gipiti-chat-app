---
date: 2026-12-08
status: in-progress
branch: fix/gipiti-279-client-ip-behind-proxy
issue: GIPITI-279
---

# Client address behind the nginx proxy

## Goal

Visitors from Russia reach Vercel through the nginx reverse proxy `193.233.231.180` (geo-routed
DNS for `gipiti.ru`, `www.gipiti.ru` and `api.gipiti.ru`). Vercel overwrites `x-forwarded-for`
with the address that connected to it, so `getClientIp` returns the proxy's address for all of
them and every limit keyed on the address is shared by the whole country: the login address
limit, the login account + address limit, the sign-up limit, the public API's bad-key budget and
the legacy payment-status limit.

After this change a request that came through the proxy is keyed by the visitor's own address,
which the proxy passes in a header of its own together with a shared secret, and a request that
did not come through the proxy cannot use that header.

## Evidence (2026-12-08, read-only)

- `dig +subnet=95.24.0.0/16 gipiti.ru @8.8.8.8` and `@77.88.8.8` answer `193.233.231.180`; from
  Spain the answer is Vercel's `76.76.21.21`.
- `vercel firewall traffic list --since 7d`: the proxy is the top client, 30.2k of about 64.8k
  requests, 677 of the listed 721 on `/login`, 416 of the listed 494 on `/register`.
- Vercel docs, `headers/request-headers`: "we currently overwrite the X-Forwarded-For header and
  do not forward external IPs"; a trusted proxy is an Enterprise feature.
- nginx on the proxy (`/etc/nginx/sites-enabled/gipiti.ru`) sends no header with the client's
  address. It has its own `limit_req` of 20 r/s per address.

## Design

One file decides the address, `server/http/client-ip.ts`:

1. The platform address is what `getClientIp` returns today: the first entry of
   `x-forwarded-for`, else `x-real-ip`. On Vercel the platform writes both, so a client cannot
   choose it.
2. A request is taken as coming from our proxy only when both hold: the platform address is in
   `TRUSTED_PROXY_IPS` (a constant, one entry today), and the header `x-gipiti-proxy-secret`
   equals the environment variable `TRUSTED_PROXY_SECRET` (at least 32 characters; compared in
   constant time). The address is then the value of `x-gipiti-client-ip` when it is a valid IP.
3. In every other case the header is ignored and the result is the platform address, exactly as
   today. That includes a proxied request whose secret or address header is missing or wrong:
   it is keyed by the proxy's address, the shared key of today, never by a value the client
   could have chosen.

Two factors, because each covers the other's failure. Without the secret, a lost
`proxy_set_header` line in nginx (a config rewrite, a new `server` block, a location that gets
its own `proxy_set_header` and so stops inheriting) would let a client behind the proxy name any
address, and nothing would show it. Without the address list, a leaked secret would let any
client on the internet do the same.

A request from a listed proxy that is not trusted (no secret configured, wrong secret, invalid
address) is logged once per server instance (`[ClientIp] …`, `console.warn`): the per-address
limits are shared for Russia again until nginx or the variable is fixed. The secret is never
logged.

Why it cannot be spoofed:

- A client that talks to Vercel directly can send both headers, but its platform address is its
  own, and it does not know the secret.
- A client that talks to the proxy cannot set either header: `proxy_set_header` replaces what the
  client sent. If nginx ever stops replacing them, the client still does not know the secret.
- Nobody can make the platform address the proxy's: Vercel writes it from the TCP peer.

The address list is a constant and not an environment variable: the address is public (it is in
DNS). When the proxy is retired or its address changes, the constant changes with it.

The first version of this plan (and of the code) trusted the address list alone and answered
`null` for a proxied request without the header. The review found that a lost nginx line would
then make the key client-chosen and invisible, so the secret and the fall-back to the platform
address replaced it.

## Files

- `server/http/client-ip.ts`: `TRUSTED_PROXY_IPS`, the two header names, the rule above.
- `server/http/__tests__/client-ip.test.ts`: new cases (below).
- `app/api/payment/status/route.ts`: key the legacy limiter by `getClientIp(...) ?? "unknown"`
  instead of the raw header.
- `app/api/payment/create-intent/route.ts`, `app/api/topup/create-intent/route.ts`: the
  `clientIp` stored in the intent's metadata comes from `getClientIp`.
- `.env.example`: `TRUSTED_PROXY_SECRET`.
- `CLAUDE.md`: where the address comes from (Authentication) and the variable (Environment
  Variables).

No change to `server/http/rate-limit.ts` or to the services: they take the address as an
argument.

## Order of work

The order of the three parts does not matter: until all of them are in place the app behaves as
it does today.

1. The app change with its tests, `pnpm check`, PR against `main`.
2. `TRUSTED_PROXY_SECRET` in Vercel (Production), a random value of 32 characters or more; the
   owner's go-ahead. A redeploy picks it up.
3. nginx (the owner's go-ahead, on the server, not in this repo): a file readable by root only,
   `/etc/nginx/snippets/gipiti-proxy-identity.conf`, with
   `proxy_set_header X-Gipiti-Client-Ip $remote_addr;` and
   `proxy_set_header X-Gipiti-Proxy-Secret "<the same value>";`, included in the `server` block
   of `gipiti.ru *.gipiti.ru` next to `proxy_set_header Host gipiti.ru;`, then `nginx -t` and
   `systemctl reload nginx`. Every later block or location that proxies to Vercel includes the
   same file.
4. After all three: sign-in from Russia works, the `[ClientIp]` warning is gone from the logs,
   and the limiter keys in Upstash (`ratelimit:login-ip:*`) hold visitors' addresses. A probe
   through the proxy that sends its own `X-Gipiti-Client-Ip: 1.2.3.4` must not produce a key
   with `1.2.3.4`.

## Rollout state

- 2026-12-08: `TRUSTED_PROXY_SECRET` added to Vercel, Production only, as a sensitive variable
  (step 2). It takes effect with the first production deploy after that.
- 2026-12-08: nginx on the proxy includes `snippets/gipiti-proxy-identity.conf` (mode 600) in
  the `gipiti.ru *.gipiti.ru` server block, tested and reloaded (step 3). The file before the
  change is in `/root/backup-20261208-proxy-identity/` on the proxy. Since then `nginx -T`
  prints the secret: read single files instead.
- Open: the deploy of this change, then the checks of step 4.

## Tests

`client-ip.test.ts`, AAA, table-driven like the existing cases. "Trusted" below means: platform
address is the proxy and the secret header equals `TRUSTED_PROXY_SECRET`.

- trusted, address header a valid IPv4: the header's address; the same with a valid IPv6, with
  surrounding spaces, with `x-real-ip` as the proxy, with the proxy as an IPv4-mapped address;
- proxy address, secret correct, address header missing, empty, `"abc"` or a list: the proxy's
  address, one warning;
- proxy address, valid address header, secret header missing or wrong: the proxy's address, one
  warning;
- proxy address, both headers, `TRUSTED_PROXY_SECRET` unset, empty or shorter than 32
  characters: the proxy's address (an empty variable never matches an empty header);
- platform address is not the proxy, correct secret and address header: the platform address;
- `x-forwarded-for` an ordinary address and `x-real-ip` the proxy, both headers: the
  `x-forwarded-for` address;
- no platform address, both headers: `null`;
- the existing cases stay unchanged.

The characterization tests (`tests/characterization/payment-intents.test.ts`,
`auth-actions.test.ts`) send an ordinary address in `x-forwarded-for` and must pass unchanged.

## Risks

- nginx stops sending the headers, or the variable is missing in Vercel: limits by address are
  shared for Russia again (today's state), and the warning shows it in the logs.
- The proxy's address changes or a second proxy appears: the same, until the constant is updated.
- The secret leaks: useless without the proxy's address. Rotate it in both places anyway.

## Not in scope

- `x-vercel-ip-*` still describe the proxy (registration region and city, the location hint in
  the chat prompt).
- The Vercel firewall bypasses the proxy's address; the edge protection for Russia is nginx.
- nginx sends `Host: gipiti.ru` for every `*.gipiti.ru`, so `api.gipiti.ru/v1/...` through the
  proxy is a 404 (GIPITI-278).

## Verification

`pnpm check` (typecheck, lint, unit tests, build); `pnpm vitest run
server/http/__tests__/client-ip.test.ts tests/characterization` for the quick loop.
