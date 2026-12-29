# Local double of Yandex ID and VK ID

A small HTTP server on `127.0.0.1` that behaves like the two services, so that e2e tests,
integration tests and manual checks never call the real ones. It refuses to run when
`NODE_ENV=production` or `VERCEL` is set.

## Running it

`pnpm test` starts it and gives the app's dev server what it needs (`playwright.config.ts`),
`NEXT_PUBLIC_APP_URL` included. Its port follows the app's `PORT`: 4010 for 3000, 4114 for 3104;
`SIGN_IN_DOUBLE_PORT` overrides it. `VERCEL` and `VERCEL_ENV` from `.env.local` are emptied for
both servers, and the app has to take an empty value as unset.
A server that already runs on the app's port is reused as it is, so it has the double only if it
was started with the variables below.

By hand:

```bash
pnpm exec tsx tests/sign-in-double/start.ts   # SIGN_IN_DOUBLE_PORT, SIGN_IN_DOUBLE_SLOW_MS
SIGN_IN_SERVICE_DOUBLE_ORIGIN=http://127.0.0.1:4010 \
  YANDEX_ID_CLIENT_ID=sign-in-double-yandex-client \
  YANDEX_ID_CLIENT_SECRET=sign-in-double-yandex-secret \
  VK_ID_CLIENT_ID=100500 \
  pnpm dev
```

The app also needs `INTEGRATIONS_ENCRYPTION_KEY`. `NEXT_PUBLIC_APP_URL` must name the local
address the app runs on: the double sends people back only to
`http://localhost|127.0.0.1:<any port>/api/sign-in/<yandex|vk>/callback`.

## Using it in a test (`helpers.ts`)

```ts
const profile = createDoubleProfile();            // or { email: null }
await answerNextSignIn(context, { outcome: "approve", profile });
// press the app's button; or, on the double's page:
await answerOnDoublePage(page, { outcome: "cancel" });
// without a browser:
await fetch(answeredAuthorizeUrl(authorizeUrl, answer), { redirect: "manual" });
```

Outcomes: `approve`, `cancel` (`error=access_denied`), `down` (the token call answers 500),
`slow` (the token call waits 30 s), `profile-down` (the token is good, the profile call answers
500). There is no "current user": an answer travels in the visitor's
own cookie or address, and codes and tokens are found only by their random values.

## What it checks

Client id, Yandex secret, PKCE verifier, redirect address (VK's code and access token only from
the body), VK's `device_id` and `state`; a code
works once and for 60 s. The e-mail is returned only with the scope that asks for it. Errors are
`{error, error_description}`: Yandex with 400 or 401, VK with 200 (its real status is not known).
