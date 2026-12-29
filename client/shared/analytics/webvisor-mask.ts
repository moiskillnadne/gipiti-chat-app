/**
 * Keeps Yandex Metrika's Webvisor from recording a chat. Metrika asks whether a
 * node matches `.ym-hide-content, .ym-hide-content *` when it reads it, some
 * time after the node appeared. See `docs/analytics.md`.
 */

export const HIDE_CONTENT_CLASS = "ym-hide-content";
export const DISABLE_TRACKLINK_CLASS = "ym-disable-tracklink";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * React's server render preloads the pictures of a chat, and Metrika sends the
 * address of a `link` as it is. The preloads have done their job by hydration.
 */
const removeImagePreloads = (targetDocument: Document): void => {
  for (const preload of targetDocument.querySelectorAll(
    'link[rel="preload"][as="image"]'
  )) {
    preload.remove();
  }
};

/** A node that left the page has no masked ancestor, so it is masked itself. */
const maskRemovedNode = (targetDocument: Document, node: Node): void => {
  // Moved, not removed.
  if (node.isConnected) {
    return;
  }
  if (node.nodeType === ELEMENT_NODE) {
    (node as Element).classList.add(HIDE_CONTENT_CLASS);
    return;
  }
  // A text node has no class. React never puts a removed node back, so it can
  // be moved into a masked wrapper.
  if (node.nodeType === TEXT_NODE && !node.parentNode) {
    const wrapper = targetDocument.createElement("span");
    wrapper.className = HIDE_CONTENT_CLASS;
    wrapper.append(node);
  }
};

/**
 * Metrika sends the address and text of a clicked link, and the class that
 * stops it counts only on the link itself.
 */
const disableLinkTracking = (event: Event): void => {
  const target = event.target as Partial<Element> | null;
  target?.closest?.("a, area")?.classList.add(DISABLE_TRACKLINK_CLASS);
};

/** Masks the document until the returned function is called. */
export const startWebvisorMask = (targetDocument: Document): (() => void) => {
  const { body, defaultView } = targetDocument;
  // On the body, so that dialogs, menus and toasts are covered too.
  body.classList.add(HIDE_CONTENT_CLASS);
  removeImagePreloads(targetDocument);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.removedNodes) {
        maskRemovedNode(targetDocument, node);
      }
    }
  });
  observer.observe(body, { childList: true, subtree: true });
  // Capture on the window: it has to run before Metrika's own window listener.
  defaultView?.addEventListener("click", disableLinkTracking, true);

  return () => {
    body.classList.remove(HIDE_CONTENT_CLASS);
    defaultView?.removeEventListener("click", disableLinkTracking, true);
    // React removes the chat from the page after this cleanup has run.
    setTimeout(() => observer.disconnect(), 0);
  };
};
