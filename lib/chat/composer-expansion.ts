/** What the composer knows about itself at this moment. */
export type ComposerSignals = {
  isTextFocused: boolean;
  /** The focus is on the text or on a button of the composer. */
  isFocusWithin: boolean;
  /** A sheet or menu of the composer is open: the focus is in a portal. */
  isOverlayOpen: boolean;
  hasText: boolean;
  /** Attached or still uploading. */
  hasFiles: boolean;
  isDictating: boolean;
};

/**
 * The phone composer: one row at rest, or expanded. The text's focus and the
 * content open it. A button's focus or an open sheet only keep it as it is, so
 * a tap on «+» at rest does not expand the field.
 */
export const getIsComposerExpanded = (
  wasExpanded: boolean,
  {
    isTextFocused,
    isFocusWithin,
    isOverlayOpen,
    hasText,
    hasFiles,
    isDictating,
  }: ComposerSignals
): boolean => {
  if (isTextFocused || hasText || hasFiles || isDictating) {
    return true;
  }
  return wasExpanded && (isFocusWithin || isOverlayOpen);
};
