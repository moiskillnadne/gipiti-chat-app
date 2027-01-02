"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { PaywallPreview } from "./paywall-types";

const isPreview = (value: string | null): value is PaywallPreview =>
  value === "50" || value === "75" || value === "empty";

/** Opens the window a tester asks for with `?paywall=`. */
export function PaywallPreviewParam({
  onPreview,
}: {
  onPreview: (preview: PaywallPreview) => void;
}) {
  const value = useSearchParams().get("paywall");

  useEffect(() => {
    if (isPreview(value)) {
      onPreview(value);
    }
  }, [value, onPreview]);

  return null;
}
