/**
 * A diagram is drawn in a sandboxed frame that cannot report its size, and
 * mermaid gives the frame the unscaled height. The size is read from the frame's
 * `data:` address instead, so that the frame keeps the diagram's proportions.
 * Only numbers are taken from it; nothing of it goes into the page.
 */

type DiagramSize = {
  width: number;
  height: number;
  /** The width the diagram is not scaled above. */
  maxWidth: number;
};

const FRAME_SELECTOR = '[aria-label="Mermaid chart"] iframe';

const BASE64_MARKER = ";base64,";

/** Enough for the opening tag of the SVG; a multiple of four, as base64 is. */
const HEAD_LENGTH = 8192;

const SVG_OPENING_TAG = /<svg\s[^>]*>/;

const VIEW_BOX =
  /\sviewBox="-?\d+(?:\.\d+)? -?\d+(?:\.\d+)? (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/;

const MAX_WIDTH =
  /\sstyle="(?:[^"]*;)?\s*max-width:\s*(\d+(?:\.\d+)?)px\s*[;"]/;

export const readDiagramSize = (source: string): DiagramSize | null => {
  const start = source.indexOf(BASE64_MARKER);

  if (!source.startsWith("data:text/html") || start === -1) {
    return null;
  }

  const from = start + BASE64_MARKER.length;
  let head: string;

  try {
    // Bytes, not characters: everything read below is ASCII.
    head = atob(source.slice(from, from + HEAD_LENGTH));
  } catch {
    // Not base64: the frame stays as mermaid made it.
    return null;
  }

  const tag = SVG_OPENING_TAG.exec(head)?.[0] ?? "";
  const viewBox = VIEW_BOX.exec(tag);
  const width = Number(viewBox?.[1]);
  const height = Number(viewBox?.[2]);

  if (!(width > 0 && height > 0)) {
    return null;
  }

  const maxWidth = Number(MAX_WIDTH.exec(tag)?.[1]);

  return { width, height, maxWidth: maxWidth > 0 ? maxWidth : width };
};

const fitFrame = (frame: HTMLIFrameElement): void => {
  const size = readDiagramSize(frame.getAttribute("src") ?? "");

  if (!size) {
    return;
  }

  Object.assign(frame.style, {
    aspectRatio: `${size.width} / ${size.height}`,
    display: "block",
    height: "auto",
    marginInline: "auto",
    maxWidth: `${size.maxWidth}px`,
    width: "100%",
  });
};

/** A ref for a message's element: fits the diagrams drawn inside it. */
export const fitDiagramFrames = (
  element: HTMLElement | null
): (() => void) | undefined => {
  if (!element) {
    return;
  }

  const fitAll = (): void => {
    for (const frame of element.querySelectorAll<HTMLIFrameElement>(
      FRAME_SELECTOR
    )) {
      fitFrame(frame);
    }
  };

  // Runs before the next paint, so a new frame is never seen at another size.
  const observer = new MutationObserver(fitAll);
  observer.observe(element, { childList: true, subtree: true });
  fitAll();

  return () => observer.disconnect();
};
