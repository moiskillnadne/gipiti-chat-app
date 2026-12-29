"use client";

import { useLayoutEffect } from "react";

import {
  HIDE_CONTENT_CLASS,
  startWebvisorMask,
} from "@/client/shared/analytics/webvisor-mask";

// Runs while the HTML is parsed, so that a slow hydration leaves no gap.
const EARLY_MASK_SCRIPT = `document.body.classList.add("${HIDE_CONTENT_CLASS}")`;

/** Mounted by a layout whose pages Webvisor must not record. */
export function WebvisorMask() {
  useLayoutEffect(() => startWebvisorMask(document), []);

  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant, has to run before hydration
      dangerouslySetInnerHTML={{ __html: EARLY_MASK_SCRIPT }}
      // React warns about a script it renders on the client; it would not run there.
      suppressHydrationWarning
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
    />
  );
}
