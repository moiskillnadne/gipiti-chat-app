# Consent to GIPITI's letters

- Flag `isLifecycleEmailsEnabled` has no `defaultValue`: read it through `server/http/read-lifecycle-emails-flag.ts` (`unknown` for a job, off for a screen). The flag gates sending and offering; unsubscribing and the links of letters work whatever it says.
- `eligibility.ts` is the one rule of who may get letters. Testers may; a deleted account or a withheld welcome bonus may not.
- `EmailConsent` is append-only, the highest id is in force, and it is the proof of consent. Writers lock the `User` row FOR NO KEY UPDATE first, as the deletion does.
- A missing `EmailState` row means the job has not decided about the welcome letter: only `stopEmails` and `closeBanner` create one here. A consent must not.
- The wording is versioned in `lib/email-preferences/consent-text.ts`: a changed string needs a new version.
- Link tokens (`link-token.ts`) never expire and carry no address. The key comes from `AUTH_SECRET` by HKDF, so rotating it breaks the links of letters already sent.
