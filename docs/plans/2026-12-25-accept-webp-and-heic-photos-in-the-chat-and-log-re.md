---
date: 2026-12-25
status: done
branch: fix/chat-upload-image-formats
session: 75a24ad3-a77a-44fc-9a1a-8d71cc5d27ac
---

# Accept WebP and HEIC photos in the chat, and log refused types

## Context

From 2026-12-20 to 2026-12-25, `POST /api/v1/uploads` refused 43 files with 415 against 339 good
starts. 32 of the 43 came from iPhones. No log records the refused type.

What I found:

- **Our own picker offers WebP and the server refuses it.** `accept` has `image/webp`
  (`components/composer/attach-menu.tsx`) and the menu says "PNG · JPG · WebP". The upload policy,
  the legacy route and the chat schema take only JPEG and PNG. Every WebP pick ends in a 415.
- **iPhones already turn HEIC from Photos into JPEG.** WebKit's source asks the photo picker for the
  "compatible" format when `accept` has no general image type. WebP is in our `accept`, so I expect
  it to arrive unchanged. That makes WebP the likely cause and HEIC the less likely one. This comes
  from reading the source, not from a phone: the iOS Simulator is not set up on this Mac.
- **Browsers can convert these files themselves.** Tested with Playwright: WebKit decodes WebP and
  HEIC and writes JPEG. Chromium does it for WebP but cannot read HEIC.
- **The server cannot convert HEIC.** Our `sharp` build reads only AVIF from that family.
- **Storing WebP as is would break some models.** xAI documents only JPEG and PNG, and our video
  handler silently ignores any other type.
- **The refusal text does not name the file**, so with several files picked the user cannot tell
  which one failed. It does list the formats, but not WebP.

Goal: WebP works everywhere, HEIC works wherever the browser can read it, any other refusal is
visible in the logs and clear to the user.

## Decision to approve

Convert in the browser, before the upload. The server policy, the API contract, the chat schema and
the database stay as they are, and every model keeps getting JPEG or PNG.

| Format | Result |
|---|---|
| JPEG, PNG | Sent unchanged, as today |
| WebP, AVIF | Converted to JPEG, or to PNG when the picture has transparency |
| HEIC, HEIF | Converted to JPEG in Safari and other iPhone browsers. In Chrome, Android and Firefox: refused with a text that says to save it as JPEG or PNG |
| GIF, BMP, TIFF, SVG, DOC, XLSX, video | Still refused, now logged |

Not included: a WASM decoder for HEIC in Chrome and Android (heavy, megabytes unpacked). Decide on
it once the new log shows how often HEIC is refused.

## Changes

1. **Log line.** In `server/modules/uploads/initiate-upload.ts`, on `unsupported_type`:
   `console.warn("[uploads] type refused", { purpose, declaredMediaType, extension, sizeBytes })`.
   A small pure helper in a new file `describe-refused-file.ts` builds the fields. The extension is
   logged only when it is 1 to 10 latin letters or digits, else `other` (a name like
   `Договор. Иванов` would leak otherwise), or `none`. A media type that is not shaped like
   `type/subtype` is logged as `invalid`. Never the name.
2. **Conversion.** New `client/shared/images/to-sendable-image.ts`:
   - Picks files by type, or by extension when the type is empty or `application/octet-stream`.
   - `createImageBitmap`, then canvas, then JPEG at quality 0.9. The long side is at most 4096 px,
     because iPhone canvases are limited to about 16.7 million pixels.
   - Transparency gives PNG. If that PNG is over `MAX_ATTACHMENT_BYTES`, JPEG on white.
   - One picture at a time, so several large photos do not exhaust a phone's memory.
   - The name gets the new extension.
   - A conversion that has not finished in 30 seconds counts as failed (added after the review), so it
     cannot block the queue and the send button.
   - If anything fails, the original file is returned and a `clientLog.error` entry is sent (type,
     size, error name). The server then refuses it with the normal text.
3. **Wiring.** `uploadFiles` (`client/shared/api/upload-file.ts`) gets an optional `prepareFile`
   step and passes the file really sent to `onSettled`. `use-attachment-upload.ts` passes the
   converter and builds the attachment from the sent file: its size must be the converted one,
   because the chat schema refuses a size over 10 MB. Project files are not touched.
4. **Texts** (`messages/ru.errors.json`, `messages/ru.json`, `domain-error-keys.ts`,
   `upload-error-message.ts`):
   - General: «Файл «{name}» не подходит. Поддерживаются JPEG, PNG, WebP, PDF, DOCX, CSV, MD, TXT и
     файлы с кодом.»
   - A picture this browser could not convert (HEIC in Chrome, a damaged WebP), on a 415 and also on
     a 413, because the size is checked before the type: «Не удалось открыть «{name}» в этом браузере.
     Сохраните картинку в JPEG или PNG и прикрепите снова.» (changed after the review: one text for
     every format instead of a HEIC one)
5. **Picker.** `accept` stays as it is (owner's decision after the simulator test below). Listing HEIC
   would not stop iOS from converting gallery photos, as first assumed, and would let a HEIC be
   picked from the Files app, where it is greyed out now. It would also offer HEIC in browsers that
   cannot open it.
6. **Landing copy.** The video landings say "WebP не подойдёт" or name only JPEG and PNG
   (`video-meta.ts`, `video-klingai.ts`, `video-bytedance.ts`, `video-google.ts`), which stops being
   true. Say JPEG, PNG or WebP.
7. **Docs.** The uploads paragraphs in `CLAUDE.md`.

## Order

Log line and its tests, then converter, wiring, texts, landing copy, docs. One PR against `main`.

## Risks

- A converted picture loses its metadata and some quality. Models scale pictures down anyway.
- An animated WebP becomes its first frame.
- Old tabs keep the old behaviour until reloaded. The new log shows them as `image/webp`.
- A HEIC over 10 MB that Chrome cannot convert is refused for its size, so it is not in the server's
  `[uploads] type refused` line. Count the client's `Image conversion failed` entries too.
- Browsers that block canvas reading (Tor) may send noise instead of the picture. Accepted.
- 415s may come from something else (video, XLS, DOC). Then the log line names it and we decide next.

## Verification

- Unit: `describe-refused-file` (safe fields only), `initiate-upload` (one log line, no name),
  converter with a stubbed canvas (scaling, alpha, fallback, one at a time), `upload-file`
  (`prepareFile`, sent file in `onSettled`), `upload-error-message` (both texts).
- Real browsers: run the converter in Playwright WebKit and Chromium on WebP, transparent WebP, HEIC
  and a picture over 4096 px.
- e2e in `tests/e2e/chat-input.test.ts`: attach a WebP and check `POST /uploads` says `image/jpeg`.
- iPhone 17 simulator, iOS 26.5, Safari (done 2026-12-25): a gallery HEIC arrives as JPEG, converted by
  iOS; a gallery WebP arrives as `image/webp` and is converted by our code; both upload. With HEIC
  added to `accept` locally, a HEIC from Files was converted by our code and uploaded.
- `pnpm check` green, then a review by the `review` agent before the PR.
- After the deploy: search the Vercel logs for `[uploads] type refused`, and compare the 415 count in
  nginx after a week.
