# Letters (`server/modules/email`)

- `layout/`: the page frame and blocks (DESIGN.md, «Письма»). A block returns HTML and text from the same values and escapes them itself; build letters from blocks only. `templates/email-verification.ts` is on this layout, the other service letters are not yet.
- `lifecycle/`: the five letters as pure functions of typed data (no database, flags or env). `welcome` goes out without consent: no prices, top-up or promotion. Links to our site go through `lifecycle/links.ts` (UTM); the unsubscribe and subscribe links go in as given.
- All prices are in `lifecycle/prices.ts` with the date they were taken; `isEmailPricesOutdated` is true after 90 days.
- `send-lifecycle-email.ts` never throws (a failure with `scope: "account"` should stop the caller's run); letters other than `welcome` carry the one-click unsubscribe headers.
- `public/images/email/`: letters already sent keep loading these files, so a new picture gets a new name.
- `npx tsx scripts/send-email-preview.ts <folder>` writes every letter to files and sends nothing.
