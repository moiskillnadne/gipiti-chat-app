"use client";

import { X } from "lucide-react";
import {
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { readBrowserCookie } from "@/lib/chat/model-cookies";
import {
  buildClosedNoticeCookie,
  EDITION_NOTICE,
  EDITION_NOTICE_COOKIE,
} from "@/lib/legal/edition-notice";

export type EditionNoticeTexts = {
  beforeOffer: string;
  offerLink: string;
  betweenLinks: string;
  privacyLink: string;
  afterPrivacy: string;
  close: string;
};

/**
 * `screen`: the page is one screen high and scrolls inside itself (the chat).
 * `document`: the page grows and the window scrolls (the account).
 */
export type EditionNoticeLayout = "screen" | "document";

/*
 * With the notice shown, a page that asks for the whole screen (`h-dvh`,
 * `min-h-dvh`) gets what is left under the notice, so the composer stays on it.
 */
const FRAME_CLASS_NAMES: Record<
  EditionNoticeLayout,
  { frame: string; content: string }
> = {
  screen: {
    frame: "flex h-dvh min-w-0 flex-col",
    content:
      "flex min-h-0 flex-1 flex-col overflow-y-auto [&>.h-dvh]:h-full [&>.min-h-dvh]:min-h-full",
  },
  document: {
    frame: "flex min-h-dvh flex-col",
    content:
      "flex flex-1 flex-col [&>.min-h-dvh]:min-h-0 [&>.min-h-dvh]:flex-1",
  },
};

const FOCUSABLE = "a[href], button:not([disabled]), textarea, input";

const LINK_CLASS_NAME = "text-ink underline underline-offset-2";

const focusFirstVisible = (container: HTMLElement | null): void => {
  const candidates = container?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [];
  const target = [...candidates].find(
    (element) => element.getClientRects().length > 0
  );
  target?.focus({ preventScroll: true });
};

export const EditionNoticeFrame = ({
  layout,
  texts,
  children,
}: {
  layout: EditionNoticeLayout;
  /** Null when there is nothing to tell. */
  texts: EditionNoticeTexts | null;
  children: ReactNode;
}): ReactElement => {
  const [isClosed, setIsClosed] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const textId = useId();
  const keptScrollRef = useRef(0);
  const notice = isClosed ? null : texts;

  // A page the router kept from before the notice was closed elsewhere.
  useEffect(() => {
    if (readBrowserCookie(EDITION_NOTICE_COOKIE) === EDITION_NOTICE.id) {
      setIsClosed(true);
    }
  }, []);

  // The window takes over the scrolling from the content: same place for the
  // reader. `instant`, because the root element scrolls smoothly.
  useLayoutEffect(() => {
    if (isClosed && keptScrollRef.current > 0) {
      window.scrollTo({ top: keptScrollRef.current, behavior: "instant" });
    }
  }, [isClosed]);

  const close = (event: MouseEvent<HTMLButtonElement>): void => {
    // biome-ignore lint/suspicious/noDocumentCookie: the server must see it on the very next navigation
    document.cookie = buildClosedNoticeCookie(
      process.env.NODE_ENV === "production"
    );
    // Pressed from the keyboard: the focus must not fall back to the page.
    if (event.detail === 0) {
      focusFirstVisible(contentRef.current);
    }
    keptScrollRef.current = contentRef.current?.scrollTop ?? 0;
    setIsClosed(true);
  };

  // `contents` keeps the tree, and what the page holds, when the notice goes.
  const classNames = notice ? FRAME_CLASS_NAMES[layout] : null;

  return (
    <div className={classNames?.frame ?? "contents"}>
      {notice && (
        <aside
          aria-labelledby={textId}
          className="flex shrink-0 items-center gap-2 border-rule border-b bg-paper-2 py-1 pr-1 pl-4 text-[13px] text-ink-2 leading-[1.45]"
        >
          <p className="min-w-0 flex-1 py-1.5" id={textId}>
            {notice.beforeOffer}
            <a
              className={LINK_CLASS_NAME}
              href="/legal/offer"
              rel="noopener"
              target="_blank"
            >
              {notice.offerLink}
            </a>
            {notice.betweenLinks}
            <a
              className={LINK_CLASS_NAME}
              href="/legal/privacy"
              rel="noopener"
              target="_blank"
            >
              {notice.privacyLink}
            </a>
            {notice.afterPrivacy}
          </p>
          <button
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] hover:bg-paper-3"
            onClick={close}
            type="button"
          >
            <X aria-hidden className="size-4" />
            <span className="sr-only">{notice.close}</span>
          </button>
        </aside>
      )}
      <div className={classNames?.content ?? "contents"} ref={contentRef}>
        {children}
      </div>
    </div>
  );
};
