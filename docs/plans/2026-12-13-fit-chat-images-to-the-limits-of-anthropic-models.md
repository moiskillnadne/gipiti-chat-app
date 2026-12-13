---
date: 2026-12-13
status: done
branch: fix/fit-chat-images-for-models
session: 1bcf68de-7cb5-4f18-b1b9-539068ce7683
---

# Fit chat images to the limits of Anthropic models

## Context

On 2026-12-13 between 13:41 and 13:45 MSK, chat `0795f59f` on Sonnet 5.5 failed seven times in a row. Nothing was charged, but the chat is dead for good: the bad images are in its first message, so every later turn fails the same way. The gateway tried five routes and each refused an image in the history for its own reason:

| route | refusal |
|---|---|
| anthropic (byok, system), claudeaws | `content.3.image.source.url`: a side is over 8000 px |
| bedrock | `content.2 … base64`: 6.6 MB is over the 5 MB maximum |
| vertexAnthropic | `content.3 … base64`: 10.9 MB is over the 10 MB maximum |

Uploads allow 10 MiB of raw bytes per image and any number of pixels (`MAX_ATTACHMENT_BYTES`, `lib/attachments/attachment-limits.ts`). Anthropic models allow:
- 8000 px on each side;
- 5 MiB of base64 on Bedrock, which is about 3.75 MiB raw;
- 10 MiB of base64 on Vertex.

The risk has grown since Sonnet 5.5 became the default model (#413, 2026-12-13). A chat is locked to its model, so the user cannot switch that chat to a model that accepts the image.

Outcome: an Anthropic text turn never sends an image that breaks these limits. An oversized image is shrunk for the model only. The stored message, the UI and what the user downloads stay as they are. Already broken chats work again on their next turn. Other models see no change and pay no cost.

## Approach

After `convertToModelMessages` in `buildModelMessages`, and only for an Anthropic model (`isAnthropicModel`, `lib/ai/models.ts`), each image `file` part sent by URL goes through these steps:
1. Download the image under the existing policy (`fetchAttachmentBytes`, `server/modules/uploads/attachment-fetch-policy.ts`).
2. Read its size with sharp.
3. If it fits, keep the URL, so the request is byte for byte what it is today.
4. If it does not fit, re-encode it and send the bytes inline, built with `buildImageDataPart` (`lib/ai/image-file-part.ts`). Keep the part's `filename` and `providerOptions`, and set `mediaType` to the output format.

**Limits** (one constant set, `ANTHROPIC_IMAGE_LIMITS`): at most 8000 px on each side and at most 3.5 MiB raw (3,670,016 bytes, about 4.7 MiB in base64). The byte limit is below Bedrock's 5 MiB of base64, so every fallback route accepts the image too.

**Re-encode** (pure, `fitImageBytes`):
1. Run `sharp(bytes, { limitInputPixels: 120_000_000 })`, then `.rotate()` to apply EXIF orientation, then resize `fit: "inside"` with `withoutEnlargement` to a long side of at most 8000.
2. A PNG source tries PNG first, at `compressionLevel` 9. If that is still too big, or the source is a JPEG, use JPEG at quality 85 with `flatten` on white.
3. While the result is over the byte limit, shrink the long side by ×0.75, down to a floor of 1024. Stop after at most 6 attempts. If it still does not fit, the result is "unfittable": keep the URL and log it.

The output is deterministic for the same bytes, so the prompt cache prefix stays stable from turn to turn.

**Revised after review (2026-12-13); these points replace the re-encode steps above.** The review measured a 9000×9000 PNG at 11 s and 1.16 GB per fit, and four such images in parallel at 26 s and +1.76 GB. The 10 s budget did not bound sharp, only the downloads.
- **Fit target: a long side of 2576 px**, not 8000. Anthropic's vision docs say Claude 4.7+ processes at most 2576 px on the long edge (older models 1568) and downscales anything larger itself, so nothing the model could see is lost. Decode once into a raw buffer, then encode from it. A PNG source is encoded as PNG at the default compression level (6), with JPEG as the fallback. The shrink loop stays only for the rare image still over the byte limit.
- **More than 20 images in one request:** Anthropic then limits every image to a stricter size (the docs' safe value is ≤ 3000 px per side). PDFs count too on Bedrock and Google-managed Vertex. The limits switch to `ANTHROPIC_MANY_IMAGES_LIMITS`: 3000 px, same bytes.
- **An image that cannot be fitted** (over 200 MP, undecodable, or still too big) is replaced with a text note, as `lib/ai/pdf-attachments.ts` does for PDFs. The note is cached, so a chat holding such an image works again. A failed download still keeps the URL, since it may be transient.
- **The wait is bounded for real:** `Promise.race` against the budget or turn signal. Only finished verdicts are applied, and unfinished work completes in the background to warm the cache.
- **One process-wide semaphore of 2 sharp jobs.** Sharp uses the libuv pool that DNS, fs and crypto of every other request also need.
- **The cache key includes the limits.** The `fitted` log line carries a short sha256 of the bytes, to check that instances agree.

**Revised after the second review (2026-12-13).**
- **Memory.** Only jpeg, png, webp and gif are decoded; any other format becomes a note. Sources that are decoded whole (WebP, GIF, interlaced PNG) become a `too_many_pixels` note when the full decode would take more than 256 MiB. Measured at 14000×14000: WebP +780 to +920 MiB, interlaced PNG about 1 GiB, while plain PNG (+234 MiB) and JPEG (+90 MiB) stream. A JPEG with a cut-off tail is decoded with `failOn: "none"`.
- **Two caches.** Source facts (size, format) are kept per URL, whatever the limits. Fit outputs are kept per fit target and URL. A chat that crosses 20 images therefore decides most images without a download.
- **Shared work.** The same image asked for by two turns at once is downloaded and decoded once. The header is read outside the sharp queue. The queue holds at most 16 jobs; past that an image keeps its URL for the turn (`[chat-images] fitting is busy`).
- **Notes.** An undecodable image and an unsupported format get "could not be read"; `too_many_pixels` and `unfittable` get "too large". A non-Blob URL (`url_not_allowed`) is cached as kept.
- **Telemetry.** A turn whose model messages carry inline file data sets `recordInputs: false`, because the OTel integration would base64-encode the bytes into every step's span.
- **Not changed.** The many-image limit stays at 3000 px, as the docs and a live request show. There is no cap on the total of inline bytes: one gateway request with 20 inline images of about 3 MB each (82 MB of base64) was answered by the direct Anthropic route.

**Cost bounds:**
- A per-instance cache keyed by URL. Blob URLs are immutable: a pathname can be written only once. The cache holds "fits" verdicts and fitted bytes, with at most 500 entries and 64 MiB of fitted bytes, and drops the oldest first. A cached "fits" means no download at all.
- At most 4 downloads at once.
- The whole step gets 10 s together with the turn's abort signal (`ctx.turnAbort.signal`). An image not checked in time keeps its URL.
- A download failure keeps the URL, logs a warning and is not cached. A decode failure becomes a note and is cached (revised, see above).
- The step never fails the turn.

**Logs** (never a URL or a file name):
- `[chat-images] fitted an image for the model` (info): `chatId`, `model`, source and result width, height and bytes, `isCached`, `durationMs`.
- `[chat-images] could not check an image` (warn): `chatId`, `model`, `reason`.
- `[chat-images] image replaced with a note` (warn): `chatId`, `model`, `reason`, the source dimensions and bytes.
- `[chat-images] fitting ran out of time` and `[chat-images] fitting is busy` (warn): `chatId`, `model`, and how many images were left.

## Files

- **New `server/modules/chat/fit-image-bytes.ts`**: the limits type, `ANTHROPIC_IMAGE_LIMITS` and the pure `fitImageBytes(bytes, limits)`. It returns `{ kind: "fits" } | { kind: "fitted", bytes, mediaType, width, height } | { kind: "unfittable", width, height }` and throws on bytes it cannot decode.
- **New `server/modules/chat/fit-images-for-model.ts`**: `getImageInputLimits(modelId)` (the Anthropic limits or `null`), `fitImagesForModel(messages, { modelId, chatId, abortSignal })` on `ModelMessage[]`, and the bounded cache with `resetImageFitCache()` for tests. It walks every user and assistant `file` part whose `mediaType` starts with `image/` and whose data is a URL. A part with no change keeps its identity, and so does the whole array when nothing changes.
- `app/(chat)/api/chat/_lib/model-messages.ts`: call it after conversion and before the empty-assistant filter. Add an optional `abortSignal` input.
- `app/(chat)/api/chat/_lib/handlers/text-chat.ts`: pass `ctx.turnAbort.signal`.
- **Tests:**
  - `server/modules/chat/__tests__/fit-image-bytes.test.ts`: real sharp, images generated in the test.
  - `server/modules/chat/__tests__/fit-images-for-model.test.ts`: `vi.mock("@/server/modules/uploads/attachment-fetch-policy")`, mocked by its `@/` path.
- `CLAUDE.md`: one gotcha on images for Anthropic models (limits, where they live, that the stored URL is kept).
- This plan, saved in `docs/plans/` on the branch, with `status: done` once finished.

## Order of work

1. The `coder` agent writes the two modules, the wiring and the tests, then runs `pnpm check:fast`.
2. I run `pnpm check` and read the diff.
3. The `review` agent reviews the diff. Its findings go back to the same coder.
4. A real check: a local dev server, an oversized test image (a 300×9000 PNG and a 6 MB noise JPEG) sent to Sonnet 5.5 through the chat, on the local database. If the dev server is not available, a script calls `fitImagesForModel` and then `streamText` against the gateway with the same messages.
5. Commit, PR.

## Risks

- **Per-turn cost for Anthropic chats with images.** On a cache miss, every image in the history is downloaded once per turn on that instance. This is bounded by the cache, by the 4 parallel downloads and by the 10 s budget. Other models do no work at all.
- **Inline bytes make the request bigger.** A fitted image at 2576 px is usually 0.5–2 MB, at most 3.5 MiB raw. Image models already get inline bytes through the gateway (`buildImageDataPart`). Production traces record the inline bytes as base64 in `ai.prompt.messages`, which a URL did not.
- **The prompt cache misses once** for an existing chat whose image is between 3.5 and 7.5 MiB. Such a chat works today on direct Anthropic and will switch from a URL to inline bytes. A sharp upgrade can do the same.
- **Memory.** The header is read without a pixel limit, and decoding is refused above 200 MP (decompression bombs), with a note instead. Decoding uses `sequentialRead`, and at most 2 sharp jobs run per process.
- **Not covered:**
  - The image-generation handler and the public API, where clients send their own bytes.

## Verification

- Unit tests:
  - A small JPEG fits.
  - A 9000×300 PNG comes back with a long side of at most 2576 and stays PNG.
  - A noise PNG over 3.5 MiB comes back as a JPEG under the limit.
  - An EXIF-rotated JPEG comes back oriented.
  - Garbage bytes throw; a 15000×15000 image is `too_many_pixels` without being decoded.
  - Two runs on the same bytes are byte-identical.
  - A non-Anthropic model makes no download and returns the same array.
  - An Anthropic model keeps the URL of an image that fits.
  - An oversized image gets inline bytes and the new `mediaType`.
  - A failed download keeps the URL and logs a warning.
  - A second call for the same URL makes no new download.
  - An undecodable or too large image becomes a note (current-message and history wording), and that verdict is cached.
  - The wait ends at the budget with the URL kept; a stopped turn downloads nothing.
  - 21 image parts make a 4000×3000 image fit under 3000 px; 20 keep its URL.
  - `filename` and `providerOptions` survive, assistant-role images are fitted, the cache evicts by bytes, and no log line holds a URL host or a file name.
- `app/(chat)/api/chat/_lib/__tests__/prompt-prefix.test.ts` still passes.
- `pnpm check`.
- The live check from step 4. It was done with a script against the gateway (`generateText`, `anthropic/claude-sonnet-5.5`, bytes inline, no Blob writes), because the full chat path needs a Blob URL. Results on 2026-12-13:
  - A raw 300×9000 PNG is refused with the production error, "dimensions exceed max allowed size: 8000 pixels". The same image fitted to 86×2576 (11 KB PNG) is answered correctly.
  - 20 small images plus a raw 4000×3000 JPEG are refused with "exceed max allowed size for many-image requests: 3000 pixels". The same JPEG fitted with the many-images limits (2576×1932) is answered correctly.
