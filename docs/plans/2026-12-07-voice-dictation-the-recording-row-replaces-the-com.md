---
date: 2026-12-07
status: done
session: 197b49aa-f083-4801-8319-d2fcf6cf9a98
---

# Voice dictation: the recording row replaces the composer toolbar

## Context

In PR #355 (`feat/voice-input`), the recording strip (timer, level bars, ✕/✓) currently shows up as an **extra row** between the textarea and the toolbar. The toolbar stays visible underneath: attach, web search, the think/image/video settings, and send.

The owner's reference screenshot uses a single row instead: `✕ | waveform | ■ | ↑`. The owner doesn't want settings changed mid-recording anyway. So while dictating, the recording row **takes the toolbar's place**, and the composer stays the same height.

## Layout while dictating (phase ≠ idle)

```
┌ composer ─────────────────────────────────────────────┐
│ [Проект: Нет]   ← kept, but inert (dimmed)            │
│ live text: ink + grey tail                            │
│ (✕)  ● 0:07  ||||·|·||||·····||··   (■)  (↑)          │
└───────────────────────────────────────────────────────┘
  esc отмена · ↵ готово          ← desktop hint line under the form
```

- **✕** (left, outlined circle): cancels and restores the draft exactly, as today.
- **● timer**: unchanged. It shows the countdown for the last 15 s because of the 3-min limit.
- **Middle**:
  - level bars, `flex-1`;
  - "Подключаемся…" while the session starts;
  - "Дописываем последние слова…" while the last words arrive.
- **■** (grey circle, `StopIcon`): stops the recording and keeps the text in the input for editing. This is today's ✓ ("Готово"); only the icon and its place change.
- **↑** (the send button's look): **finishes the recording and sends the message** once the final text has landed. This is new.
  - It is enabled while recording. It is disabled while the model is still answering, while uploads are pending, and while the session is connecting.
  - If the final text and the existing draft are both empty, nothing is sent.
  - If the message is too long, the usual toast appears and the text stays in the input.
- Buttons are 34 px; on touch screens ✕/■/↑ are 44 px.
- The tools (attach, search, think/image/video settings) and the mic button are not rendered while dictating; they come back when it ends.
- The project chip stays where it is so the text doesn't jump, but it is `inert` and dimmed.
- The desktop hint line under the form (`KeyboardHints`) switches during dictation to `esc отмена · ↵ готово`, in the same kbd style. The hint inside the recording strip goes away.
- Keyboard behaviour is unchanged: Enter = ■ (finish without sending), Esc = ✕.

## Files

- `components/composer/composer-actions.tsx`:
  - New props `isVoiceActive` and `recordingRow: ReactNode`.
  - When `isVoiceActive`, render the recording row instead of the tools and the mic. Stays under 200 lines.
  - Alternative: `multimodal-input.tsx` picks one or the other, whichever reads better.
- `components/composer/voice/voice-recording-bar.tsx`:
  - Becomes the row itself: ✕ on the left, then timer, waves or status, ■, ↑.
  - Drop the `mx-2.5 mt-1 … bg-paper` panel styling and the inline hint.
  - New props `onFinishAndSend` and `isSendDisabled`.
- `components/composer/voice/use-voice-composer.ts`:
  - New `finishAndSend()` and an `onSendAfterDictation` option.
  - `finishAndSend` marks the run "send when done" (a ref), then calls `dictation.finish()`.
  - `handleResult` keeps that mark with the merged value.
  - The existing `useLayoutEffect` sees `input === merged value` and then calls `onSendAfterDictation()` once.
  - `cancel`, an abandoned run (chat switch), an error, and a new start all clear the mark. An abandoned run never sends.
- `components/multimodal-input.tsx`:
  - Pass `submitForm` as `onSendAfterDictation`, through a latest-ref so it uses the merged `input`. Guard it with `!isStreaming && uploadQueue.length === 0 && input.trim()`.
  - Wrap `ProjectPickerPopover` in a `div` with `inert` while `voice.isActive`.
  - Move the recording row into the actions slot.
  - Pass `isVoiceActive` to `KeyboardHints`.
- `components/composer/keyboard-hints.tsx`: an `isVoiceActive` prop that swaps in the esc/enter hints.
- `messages/ru.json` (`chat.input.voice`):
  - `done` removed; ■ reuses the existing `stop` ("Остановить запись").
  - New `finishAndSend: "Отправить"`, `kbdHintCancel: "отмена"`, `kbdHintDone: "готово"`.
  - Remove `hint` if nothing uses it any more.
- Tests:
  - Unit tests for the "send when done" logic. If it doesn't fit in the hook, extract a pure helper, e.g. `voice-send-intent.ts`.
  - Existing voice tests keep passing.
- `CLAUDE.md` (voice client bullet) and `docs/plans/2026-12-06-voice-input.md`: describe the single row, ■ and ↑ sends.

## Order of work

1. Plan file into the worktree's `docs/plans/` (the hook writes it to the main checkout).
2. Sonnet implements, then runs `pnpm check:fast`, then `pnpm check`. One commit: `feat(chat): one recording row in place of the composer toolbar`.
3. Opus reviews the diff, especially:
   - finish-and-send races: ↑ then ✕ during finalizing, a chat switch, the stream starting meanwhile;
   - `inert` and focus;
   - a11y labels.

   Sonnet fixes the findings.
4. Browser check (fake mic as before, `voice-dev` launch entry re-added temporarily):
   - desktop: the row replaces the toolbar, ■ keeps text, ↑ sends exactly once;
   - ✕ restores the draft;
   - Esc in the model picker closes only the picker;
   - mobile 375 px.

   Screenshots go to the owner.
5. Push to `feat/voice-input` (PR #355), update the PR body (layout and ↑ behaviour), and remove the temporary launch entry.

## Risks

- **Double send**: the layout effect could fire twice (StrictMode, re-renders). The mark is cleared before calling submit, and the effect checks it.
- **↑ pressed but the final never arrives** (error or empty result): the mark must clear on error/idle, or it could fire on a later manual edit.
- **`inert` on the chip**: the chip must not keep focus while inert. Focus moves to the textarea or stays on the row's buttons.
- **Toolbar unmount/remount**: popover state is lost while dictating, which is acceptable since they can't be used then anyway.

## Verification

- `pnpm check` green.
- Unit tests: ↑ sends exactly once after the final; ✕ after ↑ during finalizing doesn't send; an abandoned run doesn't send; an empty result doesn't send.
- Manual browser run as in step 4. Check the network tab for one `POST /api/chat` after ↑, and for the `finish` call.

## Review changes (departures from the plan above)

- ↑ never sends text that may be cut off: `onResult` gets `{ isComplete }` (false when the stream failed or `FINALIZE_TIMEOUT_MS` fired, `VoiceRun.didFinalizeTimeOut`); the text is still inserted, with the toast "Текст вставлен, но не отправлен".
- While the model is answering, the stop-generation button takes ↑'s place. Pending uploads keep ↑ `aria-disabled`. A deferred send blocked at the last moment toasts (`waitForResponse`, `waitForUpload`).
- ■, ↑ and ✕ use `aria-disabled`; the row focuses ■ on mount if focus was lost, and the composer focuses the textarea (non-touch) when the row goes away with focus on `body`.
- The level bars keep 120 levels, right-aligned and clipped on the left, so they fill the row.
- Below `sm` the countdown shows only the coloured timer.
- `multimodal-input.tsx` is split: `use-composer-submit.ts`, `composer-attachment-row.tsx`.
- Tests: the repo has no DOM test environment, so instead of `renderHook` the send logic is a closure (`createVoiceSendController`) tested directly (send once, idle without result, incomplete result).
- After stop-generation hands its slot back to send (the recording row's ↑ and the toolbar's send button), send clicks are ignored for 500 ms (`useSendGraceAfterStop`, `send-grace.ts`), so a double-click on stop cannot send.
- A result with an uncommitted grey tail (`interim`) counts as incomplete: inserted, not sent.
- A waiting send intent is voided by any non-matching input.
