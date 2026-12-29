"use client";

import { useEffect } from "react";

import {
  buildPostedCookie,
  type SiteVariant,
} from "@/lib/experiments/site-experiment";

/**
 * Tells the proxy which version of the page a form is posted from, so that the
 * server action is answered by it. The answer of an action that sets cookies
 * renders the route anew: the other version would replace the form and lose the
 * success it was waiting for.
 *
 * Written at the moment of the submit, not when the page is served: another tab
 * or a prefetch cannot change it in between.
 */
export function FormVersion({ variant }: { variant: SiteVariant }): null {
  useEffect(() => {
    const remember = (): void => {
      // biome-ignore lint/suspicious/noDocumentCookie: must be set before the request the submit sends
      document.cookie = buildPostedCookie(variant);
    };
    // Capture on `window`: before React starts the form's action.
    window.addEventListener("submit", remember, true);

    return () => window.removeEventListener("submit", remember, true);
  }, [variant]);

  return null;
}
