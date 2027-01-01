"use client";

import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { track } from "@/client/shared/analytics/analytics";
import { type AppPageVariant, refineVariant } from "@/lib/app-release/device";

/**
 * Shows the page the server chose, or the one the browser knows better (an
 * iPad, Telegram's browser), and reports which it was.
 */
export const DeviceSwitch = ({
  variant,
  views,
  isFromApp,
}: {
  variant: AppPageVariant;
  views: Partial<Record<AppPageVariant, ReactNode>>;
  isFromApp: boolean;
}): ReactElement => {
  const [shownVariant, setShownVariant] = useState(variant);
  // The views are new elements on every render; only the first set is asked.
  const viewsRef = useRef(views);

  // Once per page view: the server's choice and `from` do not change on it.
  useEffect(() => {
    const refined = refineVariant(variant, {
      userAgent: navigator.userAgent,
      touchPoints: navigator.maxTouchPoints,
      isInsideTelegram:
        "TelegramWebview" in window || "TelegramWebviewProxy" in window,
    });
    const nextVariant = viewsRef.current[refined] ? refined : variant;
    setShownVariant(nextVariant);
    track("app_page_viewed", { variant: nextVariant, isFromApp });
  }, [variant, isFromApp]);

  return <>{views[shownVariant]}</>;
};
