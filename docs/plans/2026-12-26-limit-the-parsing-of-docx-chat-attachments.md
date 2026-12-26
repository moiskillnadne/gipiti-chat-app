---
date: 2026-12-26
status: done
branch: claude/ecstatic-darwin-ff3467
---

# Limit the parsing of .docx chat attachments

## Goal

A `.docx` attached to a chat is parsed by `mammoth` in the server process. Limits on its
unpacked size, on time and on memory are missing and are being added. Project files already
have them: a zip guard and a worker thread with a heap cap and a time limit (#436). Chat
attachments get the same ones. The worker adds about 90 ms per document.

## Decisions

- **Shared code** moves from `server/modules/projects/file-text/` to
  `server/modules/document-parser/` (`parse-in-worker.ts`, `parser-worker.mjs`,
  `zip-guard.mjs`), so that neither the chat nor the projects own it. `lib/` may import it
  (`tests/architecture`).
- **HTML mode.** The worker gets `kind: "docx-html"`: `convertToHtml` with images dropped to
  the placeholder. The cut to 200 000 characters stays in `lib/ai/docx-extract.ts`. The text
  of an ordinary document is byte-identical to what the process made before, because it is
  part of the cached prompt prefix.
- **Still one parser at a time** on an instance, because each may take up to 768 MB of heap.
  A chat turn goes ahead of waiting project files (`priority`), and a waiting parse whose
  signal aborts is rejected at once, not when its turn comes.
- **A shorter parse limit for chat documents** (10 s, project files keep 20 s): other people's
  turns wait for the same parser.
- **One parse at a time per turn**, so that a long history never fills the queue ahead of other
  users. Downloads of a turn stay parallel.
- **One deadline for the documents of a turn** (30 s: downloads, waiting and parsing), joined
  with the turn's stop signal. A document not read by then gets the note.
- **A refused, timed-out or broken document** becomes the note that unreadable documents
  already get. The turn never fails.
- **Results are remembered per process by URL** (stored blobs never change): every turn reads
  the documents of the whole history again, so without this each turn would pay for the worker
  again, and a document that runs into the time limit would hold the parser on every turn.
  A text is kept for good. "Unreadable" is kept 10 minutes, and only when the document is the
  cause (the zip guard, the time limit, the heap limit, the parser's own errors), because the
  time and heap limits can also come from a slow instance. Not remembered: a failed download,
  an abort, the deadline, the process-wide memory check, and a parser or library that did not
  start, because they say nothing about the document.

## Files

- `server/modules/document-parser/*` (moved, HTML mode, priority)
- `server/modules/projects/file-text/{extract-file-text,process-project-file}.ts` (imports,
  priority)
- `lib/ai/docx-extract.ts`, a small cache next to it
- `app/(chat)/api/chat/_lib/model-messages.ts` (passes the stop signal)
- tests, `CLAUDE.md`

## Risks

- A very large honest document (over 16 MB of XML) that was read before is now refused. Its
  text was cut to 200 000 characters anyway; the same limit holds for project files.
- The worker must be in the production bundle of `/api/chat`.
- zip64 files and archives with a broken unrelated entry are now refused.
- A steady flow of chat documents goes ahead of project files and can use up the 3 attempts of
  a waiting one. Accepted.

## Verification

- Unit: a zip that inflates too far, too many parts, a timeout, an ordinary document compared
  byte by byte with a direct `mammoth` call, the cache, the queue order, an abort in the queue.
- `pnpm check`, `pnpm check:characterization-diff`.
- After the build: the trace of the chat route lists the worker's chunk, and that chunk parses
  a document.
