import type { ReactElement } from "react";

/** Shows every item when there is no script to press the button with. */
const NO_SCRIPT_CSS = "[data-collapsible] > li { display: block !important; }";

/** For every page with a `CollapsibleList`. */
export const NoScriptExpand = (): ReactElement => (
  <noscript>
    <style>{NO_SCRIPT_CSS}</style>
  </noscript>
);
