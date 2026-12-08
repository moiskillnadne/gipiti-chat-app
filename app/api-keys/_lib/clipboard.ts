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

/** The parts of a textarea the selection copy touches. */
type FieldLike = {
  value: string;
  style: { position: string; opacity: string };
  setAttribute: (name: string, value: string) => void;
  select: () => void;
  remove: () => void;
};

/** Where the temporary field goes; a real element in the page. */
type ContainerLike = { append: (field: never) => void };

/** The parts of `document` the selection copy touches. */
type DocumentLike = {
  createElement: (tag: "textarea") => FieldLike;
  execCommand: (command: "copy") => boolean;
};

/**
 * The old copy: a temporary textarea, selected, then `execCommand("copy")`.
 * The field goes **inside the container** (the dialog the user is in), never
 * onto `document.body`: a modal's focus trap would pull the selection out of
 * a field outside it, and `execCommand` still says `true`, so the page would
 * believe a key was copied that never was. The field is always removed.
 */
export const copyWithSelectionIn = (
  text: string,
  container: ContainerLike,
  doc: DocumentLike
): boolean => {
  const field = doc.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  container.append(field as never);

  try {
    field.select();

    return doc.execCommand("copy");
  } finally {
    field.remove();
  }
};

/**
 * The browser's own clipboard, for the page to use. `container` is the
 * element the selection copy works inside (the page's modal), or `null` for
 * the body when there is no modal.
 */
export const browserClipboard = (
  container: HTMLElement | null
): ClipboardEnvironment => ({
  writeText: navigator.clipboard?.writeText
    ? (text) => navigator.clipboard.writeText(text)
    : null,
  copyWithSelection: (text) =>
    copyWithSelectionIn(text, container ?? document.body, document),
});
