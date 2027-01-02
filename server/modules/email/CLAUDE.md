# Letters (`server/modules/email`)

- `layout/`: the page frame and blocks (DESIGN.md, «Письма»). A block returns HTML and text from the same values and escapes them itself; build letters from blocks only. `templates/email-verification.ts` is on this layout, the other service letters are not yet.
- `lifecycle/`: the five letters as pure functions of typed data (no database, flags or env). `welcome` goes out without consent: no prices, top-up or promotion. Links to our site go through `lifecycle/links.ts` (UTM); the unsubscribe and subscribe links go in as given.
- All prices are in `lifecycle/prices.ts` with the date they were taken; `isEmailPricesOutdated` is true after 90 days.
- `send-lifecycle-email.ts` never throws (a failure with `scope: "account"` should stop the caller's run); letters other than `welcome` carry the one-click unsubscribe headers.
- `public/images/email/`: letters already sent keep loading these files, so a new picture gets a new name.
- `npx tsx scripts/send-email-preview.ts <folder>` writes every letter to files and sends nothing.

## The job that sends (`server/modules/lifecycle-emails/`)

`/api/cron/lifecycle-emails`, every 10 minutes: welcome decisions (`EmailState`), the low-balance mark, welcomes and unfinished sends, then letters 2-5. Letters 2-5 are chosen only by runs that start 11:00-11:59 Moscow; all gaps are Moscow calendar days. `choose-letter.ts` is pure: change a rule there and in its table test.

- Only production sends; elsewhere a dry run that writes nothing, unless `RESEND_BASE_URL` points at this machine (a preview has production rows and a real key).
- At most 50 letters 1-5 per UTC day (Resend counts its quota of sent and received mail in it, and codes need the rest), letters 2-5 at most 35 of them.
- "Last wrote" is the later of the last user message and the last chat charge: deleting a chat deletes messages, and `UserActivityDay` counts visits.
- The flag unreadable (also: not created yet) writes no `EmailState` and raises no alert.
- The last check and the claim are one transaction under the `User` row lock; the call follows it. The whole run holds a transaction advisory lock (a session lock is lost behind Neon's pooler), so a run must end within Neon's idle-in-transaction limit of 5 minutes.
- `attempts` is counted before a call and taken back only after a clear refusal. `attempts = 0`: safe to send at any age, and `created_at` moves to the next call. Otherwise a retry waits 10 min, 30 min, 2 h, 6 h and stops after 24 h (Resend forgets the key). Three calls in a row with no answer or a 5xx stop the run.
- A `failed` row counts as a passed letter.
- A letter refused by itself is not given up until another goes out (a malformed key looks the same): `error_code` `held:<name>`. Three in a row stop the run.
- `/api/webhooks/resend` stops letters 2-5 on a complaint, a permanent bounce or a suppression (`handle-delivery-event.ts`); a stopped account gets no welcome either.

## Consents and links (`server/modules/email-preferences/`)

- Flag `isLifecycleEmailsEnabled` has no `defaultValue`: read it through `server/http/read-lifecycle-emails-flag.ts` (`unknown` for a job, off for a screen). The flag gates sending and offering; unsubscribing and the links of letters work whatever it says.
- `eligibility.ts` is the one rule of who may get letters. Testers may; a deleted account or a withheld welcome bonus may not.
- `EmailConsent` is append-only, the highest id is in force, and it is the proof of consent. Writers lock the `User` row FOR NO KEY UPDATE first, as the deletion does.
- A missing `EmailState` row means the job has not decided about the welcome letter: only `stopEmails` and `closeBanner` create one there. A consent must not.
- The wording is versioned in `lib/email-preferences/consent-text.ts`: a changed string needs a new version.
- Link tokens (`link-token.ts`) never expire and carry no address. The key comes from `AUTH_SECRET` by HKDF, so rotating it breaks the links of letters already sent.
