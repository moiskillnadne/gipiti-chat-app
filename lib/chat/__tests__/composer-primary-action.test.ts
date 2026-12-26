import { describe, expect, it } from "vitest";

import {
  type ComposerActions,
  getComposerActions,
} from "@/lib/chat/composer-primary-action";

type Row = [
  name: string,
  state: {
    hasText: boolean;
    isStreaming: boolean;
    hasPendingUploads: boolean;
    isDictationAvailable: boolean;
  },
  expected: ComposerActions,
];

const idle = {
  hasText: false,
  isStreaming: false,
  hasPendingUploads: false,
  isDictationAvailable: true,
};

const rows: Row[] = [
  [
    "an empty draft offers dictation",
    idle,
    { primary: "dictate", hasSecondaryMic: false },
  ],
  [
    "an empty draft without dictation shows a disabled send",
    { ...idle, isDictationAvailable: false },
    { primary: "send-disabled", hasSecondaryMic: false },
  ],
  [
    "files without text do not allow sending",
    { ...idle, hasPendingUploads: true },
    { primary: "dictate", hasSecondaryMic: false },
  ],
  [
    "text sends, with the mic beside it",
    { ...idle, hasText: true },
    { primary: "send", hasSecondaryMic: true },
  ],
  [
    "text sends without a mic when dictation is unavailable",
    { ...idle, hasText: true, isDictationAvailable: false },
    { primary: "send", hasSecondaryMic: false },
  ],
  [
    "a pending upload disables sending",
    { ...idle, hasText: true, hasPendingUploads: true },
    { primary: "send-disabled", hasSecondaryMic: true },
  ],
  [
    "a running answer offers stop, with the mic beside it",
    { ...idle, isStreaming: true },
    { primary: "stop", hasSecondaryMic: true },
  ],
  [
    "stop wins over text and uploads",
    {
      hasText: true,
      isStreaming: true,
      hasPendingUploads: true,
      isDictationAvailable: false,
    },
    { primary: "stop", hasSecondaryMic: false },
  ],
];

describe("getComposerActions", () => {
  it.each(rows)("%s", (_name, state, expected) => {
    // Act
    const actions = getComposerActions(state);

    // Assert
    expect(actions).toEqual(expected);
  });
});
