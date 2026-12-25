/** What the composer's main button does right now. */
export type ComposerPrimaryAction =
  | "dictate"
  | "send"
  | "send-disabled"
  | "stop";

export type ComposerActions = {
  primary: ComposerPrimaryAction;
  /** A second, smaller microphone next to the main button. */
  hasSecondaryMic: boolean;
};

type ComposerActionsArgs = {
  /** The trimmed draft is not empty. Attached files alone do not count. */
  hasText: boolean;
  isStreaming: boolean;
  hasPendingUploads: boolean;
  isDictationAvailable: boolean;
};

export const getComposerActions = ({
  hasText,
  isStreaming,
  hasPendingUploads,
  isDictationAvailable,
}: ComposerActionsArgs): ComposerActions => {
  if (isStreaming) {
    return { primary: "stop", hasSecondaryMic: isDictationAvailable };
  }

  if (!hasText) {
    return {
      primary: isDictationAvailable ? "dictate" : "send-disabled",
      hasSecondaryMic: false,
    };
  }

  return {
    primary: hasPendingUploads ? "send-disabled" : "send",
    hasSecondaryMic: isDictationAvailable,
  };
};
