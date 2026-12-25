import { describe, expect, it } from "vitest";

import {
  type ComposerSignals,
  getIsComposerExpanded,
} from "@/lib/chat/composer-expansion";

const RESTING: ComposerSignals = {
  isTextFocused: false,
  isFocusWithin: false,
  isOverlayOpen: false,
  hasText: false,
  hasFiles: false,
  isDictating: false,
};

/** Runs the machine over a series of moments, from rest. */
const runFromRest = (steps: Partial<ComposerSignals>[]): boolean =>
  steps.reduce(
    (wasExpanded, step) =>
      getIsComposerExpanded(wasExpanded, { ...RESTING, ...step }),
    false
  );

const TEXT_FOCUS = { isTextFocused: true, isFocusWithin: true };

describe("getIsComposerExpanded", () => {
  it("rests with nothing going on", () => {
    expect(runFromRest([{}])).toBe(false);
  });

  it("opens on the focus of the text", () => {
    expect(runFromRest([TEXT_FOCUS])).toBe(true);
  });

  it.each(["hasText", "hasFiles", "isDictating"] as const)(
    "is expanded from the start with %s",
    (signal) => {
      expect(runFromRest([{ [signal]: true }])).toBe(true);
    }
  );

  it("closes when the focus leaves an empty composer", () => {
    expect(runFromRest([TEXT_FOCUS, {}])).toBe(false);
  });

  it.each(["hasText", "hasFiles", "isDictating"] as const)(
    "stays expanded without focus while it has %s",
    (signal) => {
      expect(runFromRest([TEXT_FOCUS, { [signal]: true }])).toBe(true);
    }
  );

  it("stays expanded while the focus is on one of its buttons", () => {
    expect(runFromRest([TEXT_FOCUS, { isFocusWithin: true }])).toBe(true);
  });

  it("stays expanded under its own sheet, and back on the button", () => {
    const steps = [
      TEXT_FOCUS,
      { isOverlayOpen: true },
      { isFocusWithin: true },
    ];

    expect(runFromRest(steps)).toBe(true);
  });

  it("does not open for «+» pressed at rest, its sheet or the focus back", () => {
    const steps = [{ isOverlayOpen: true }, { isFocusWithin: true }];

    expect(runFromRest([steps[0]])).toBe(false);
    expect(runFromRest(steps)).toBe(false);
  });

  it("closes again once the last content is gone and nothing holds it", () => {
    expect(runFromRest([{ hasFiles: true }, {}])).toBe(false);
  });
});
