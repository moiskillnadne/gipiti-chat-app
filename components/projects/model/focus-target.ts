type Focusable = {
  focus: () => void;
  getClientRects: () => ArrayLike<unknown>;
};

const isShown = (element: Focusable): boolean =>
  element.getClientRects().length > 0;

/**
 * Where the focus goes after an action moved or removed a row: the row's menu
 * button where the row now is, else the page heading that is on screen (the
 * phone and the desktop have one each).
 */
export const chooseFocusTarget = <Element extends Focusable>(
  rowButtons: readonly Element[],
  headings: readonly Element[]
): Element | null => rowButtons.find(isShown) ?? headings.find(isShown) ?? null;
