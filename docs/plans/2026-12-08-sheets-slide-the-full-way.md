---
date: 2026-12-08
status: done
---

# Sheets slide the full way

## Goal

The mobile sidebar (`Sheet`, side `left`) and the bottom sheets of the top-up, cancel, resume and
API-key dialogs on a phone do not slide in or out: only the fade is visible. A Performance trace
of the mobile sidebar (iPhone 16 emulation) shows the panel at its final place in the first frame
after the tap, and on close the overlay fades while the panel stands still and then vanishes.

Cause: `tailwindcss-animate` 1.0.7 builds `animationTranslate` as
`{ DEFAULT: "100%", ...theme("translate") }`. Under Tailwind v4 `theme("translate")` carries its
own `DEFAULT` from the spacing scale, so a bare `slide-in-from-left` compiles to
`--tw-enter-translate-x: -0.25rem` (4px) instead of `-100%`. `slide-in-from-left-full` compiles to
`-100%` (checked with the installed `@tailwindcss/node` 4.3.5). Classes with an explicit value
(`slide-in-from-left-2`, `slide-in-from-top-[48%]`) are not affected.

Second, Radix presence unmounts a closed dialog only on `animationend`, which runs on the main
thread. Without `animation-fill-mode: forwards` a busy main thread lets the finished exit snap back
to the open state until the event is handled. A closed sheet or dialog keeps its exit's end state
with `data-[state=closed]:fill-mode-forwards`.

## Files

- `components/ui/sheet.tsx`: the four sides use `-full`; overlay and content keep the exit's end
  state.
- `components/ui/dialog.tsx`: overlay and content keep the exit's end state.
- `app/subscription/_components/top-up-dialog.tsx`,
  `app/subscription/manage/_components/cancel-flow-dialog.tsx`,
  `app/subscription/manage/_components/resume-dialog.tsx`,
  `app/api-keys/_components/key-dialog-frame.tsx`: the phone bottom sheet uses
  `slide-in-from-bottom-full` / `slide-out-to-bottom-full`.

## Order

1. Replace the bare slide classes.
2. Add `data-[state=closed]:fill-mode-forwards` to the Sheet and Dialog overlay and content.
3. `pnpm check`; grep the built CSS for the new classes.

## Risks

- The bottom sheets keep the Dialog's `zoom-in-95` / `zoom-out-95`, now together with a full
  slide. Left as is; it was already combined with the (4px) slide.
- `fill-mode-forwards` applies only in the closed state, so reopening starts the enter animation
  from scratch.

## Verification

- `pnpm check`.
- The built CSS has `--tw-enter-translate-x:-100%` for `slide-in-from-left-full` and
  `animation-fill-mode:forwards` for the closed state.
- Optional: a new Performance trace of the mobile sidebar without CPU throttling.
