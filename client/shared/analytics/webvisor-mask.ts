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

const guardedDocuments = new WeakSet<Document>();
const pendingUnmasks = new WeakMap<Document, ReturnType<typeof setTimeout>>();

/**
 * Masks what the class on the body cannot: removed nodes and clicked links.
 * It acts only while the body is masked. The counter installs it on every page,
 * before its tag is requested: a click listener or an observer of Metrika's that
 * came first would read a link or a node before these have marked it.
 */
export const installWebvisorGuard = (targetDocument: Document): void => {
  const { body, defaultView } = targetDocument;
  if (guardedDocuments.has(targetDocument)) {
    return;
  }
  guardedDocuments.add(targetDocument);
  const isMasked = (): boolean => body.classList.contains(HIDE_CONTENT_CLASS);

  new MutationObserver((mutations) => {
    if (!isMasked()) {
      return;
    }
    for (const mutation of mutations) {
      for (const node of mutation.removedNodes) {
        maskRemovedNode(targetDocument, node);
      }
    }
  }).observe(body, { childList: true, subtree: true });

  // Capture on the window, the first place a click reaches.
  defaultView?.addEventListener(
    "click",
    (event) => {
      if (isMasked()) {
        disableLinkTracking(event);
      }
    },
    true
  );
};

/** Masks the document until the returned function is called. */
export const startWebvisorMask = (targetDocument: Document): (() => void) => {
  const { body } = targetDocument;
  clearTimeout(pendingUnmasks.get(targetDocument));
  // On the body, so that dialogs, menus and toasts are covered too.
  body.classList.add(HIDE_CONTENT_CLASS);
  removeImagePreloads(targetDocument);

  return () => {
    // React removes the chat from the page after this cleanup has run, and the
    // guard marks those nodes only while the body is still masked.
    pendingUnmasks.set(
      targetDocument,
      setTimeout(() => body.classList.remove(HIDE_CONTENT_CLASS), 0)
    );
  };
};
