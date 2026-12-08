/** The parts of the browser the copy needs; tests pass their own. */
export type ClipboardEnvironment = {
  writeText: ((text: string) => Promise<void>) | null;
  /** The old `execCommand("copy")` path for pages without the async API. */
  copyWithSelection: (text: string) => boolean;
};

/**
 * Puts the text on the clipboard. Resolves to `true` only when it got there:
 * the page shows "copied" on that, never on a guess. Never throws.
 */
export const writeTextToClipboard = async (
  text: string,
  environment: ClipboardEnvironment
): Promise<boolean> => {
  if (environment.writeText) {
    try {
      await environment.writeText(text);

      return true;
    } catch {
      // Refused (no permission, page not focused): try the old way below.
    }
  }

  try {
    return environment.copyWithSelection(text);
  } catch {
    return false;
  }
};

const copyWithSelection = (text: string): boolean => {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();

  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
  }
};

/** The browser's own clipboard, for the page to use. */
export const browserClipboard = (): ClipboardEnvironment => ({
  writeText: navigator.clipboard?.writeText
    ? (text) => navigator.clipboard.writeText(text)
    : null,
  copyWithSelection,
});
