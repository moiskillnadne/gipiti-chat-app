"use client";

import { type ComponentType, lazy, Suspense, useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { hideReasoning } from "./hide-reasoning";
import type { ResponseProps } from "./response";
import {
  getLoadedResponse,
  loadResponse,
  retryLoadResponse,
} from "./response-loader";

/**
 * The message as written, without its reasoning, while the renderer is not
 * here. React text, so no markup of the message is ever interpreted.
 */
export const PlainResponse = ({ children, className }: ResponseProps) => (
  <div
    className={cn("size-full whitespace-pre-wrap break-words", className)}
    data-testid="plain-response"
  >
    {typeof children === "string" ? hideReasoning(children) : children}
  </div>
);

/** What a failed download leaves: the text, until a retry brings the renderer. */
const RetryingResponse = (props: ResponseProps) => {
  const [Renderer, setRenderer] = useState<ComponentType<ResponseProps> | null>(
    getLoadedResponse
  );

  useEffect(() => {
    if (Renderer) {
      return;
    }
    return retryLoadResponse((loaded) => setRenderer(() => loaded));
  }, [Renderer]);

  return Renderer ? <Renderer {...props} /> : <PlainResponse {...props} />;
};

const DownloadedResponse = lazy(async () => {
  try {
    return { default: await loadResponse() };
  } catch {
    // `lazy` keeps a rejection for good, so the failure is handled inside.
    return { default: RetryingResponse };
  }
});

/** `Response`, downloaded when first needed. */
export const LazyResponse = (props: ResponseProps) => {
  // Decided once, so a renderer that arrives later does not remount the text.
  const [Loaded] = useState(getLoadedResponse);

  // No boundary around a renderer that is here: the server would send a long
  // answer as its fallback first and swap it in afterwards.
  if (Loaded) {
    return <Loaded {...props} />;
  }

  return (
    <Suspense fallback={<PlainResponse {...props} />}>
      <DownloadedResponse {...props} />
    </Suspense>
  );
};
