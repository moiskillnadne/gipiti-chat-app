import { useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { resolveScrollBehavior } from "@/lib/dom/scroll-behavior";

type ScrollFlag = ScrollBehavior | false;

/** Closer to the end than this counts as being at the end. */
const AT_BOTTOM_PX = 100;
/** Below `md`, where the composer grows and shrinks under the messages. */
const PHONE_QUERY = "(max-width: 767px)";

export function useScrollToBottom() {
  const containerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const shouldReduceMotion = useReducedMotion();

  const { data: scrollBehavior = false, mutate: setScrollBehavior } =
    useSWR<ScrollFlag>("messages:should-scroll", null, { fallbackData: false });

  const handleScroll = useCallback(() => {
    if (!containerRef.current) {
      return;
    }
    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;

    // Check if we are within 100px of the bottom (like v0 does)
    setIsAtBottom(scrollTop + clientHeight >= scrollHeight - AT_BOTTOM_PX);
  }, []);

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const container = containerRef.current;

    let previousHeight = container.clientHeight;
    const resizeObserver = new ResizeObserver(() => {
      // The composer grew under the messages: at the end, stay at the end.
      const shrunkBy = previousHeight - container.clientHeight;
      previousHeight = container.clientHeight;
      const { scrollHeight, scrollTop, clientHeight } = container;
      const distanceBefore = scrollHeight - scrollTop - clientHeight - shrunkBy;
      if (
        shrunkBy > 0 &&
        distanceBefore <= AT_BOTTOM_PX &&
        window.matchMedia(PHONE_QUERY).matches
      ) {
        container.scrollTop += shrunkBy;
      }
      requestAnimationFrame(() => {
        handleScroll();
      });
    });

    const mutationObserver = new MutationObserver(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          handleScroll();
        });
      });
    });

    resizeObserver.observe(container);
    mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "data-state"],
    });

    handleScroll();

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [handleScroll]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    container.addEventListener("scroll", handleScroll);
    handleScroll(); // Check initial state

    return () => {
      container.removeEventListener("scroll", handleScroll);
    };
  }, [handleScroll]);

  useEffect(() => {
    if (scrollBehavior && containerRef.current) {
      const container = containerRef.current;
      const scrollOptions: ScrollToOptions = {
        top: container.scrollHeight,
        behavior: resolveScrollBehavior(scrollBehavior, shouldReduceMotion),
      };
      container.scrollTo(scrollOptions);
      setScrollBehavior(false);
    }
  }, [scrollBehavior, setScrollBehavior, shouldReduceMotion]);

  const scrollToBottom = useCallback(
    (currentScrollBehavior: ScrollBehavior = "smooth") => {
      setScrollBehavior(currentScrollBehavior);
    },
    [setScrollBehavior]
  );

  function onViewportEnter() {
    setIsAtBottom(true);
  }

  function onViewportLeave() {
    setIsAtBottom(false);
  }

  return {
    containerRef,
    endRef,
    isAtBottom,
    scrollToBottom,
    onViewportEnter,
    onViewportLeave,
  };
}
