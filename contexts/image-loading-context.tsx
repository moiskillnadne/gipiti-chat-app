"use client";

import { createContext, useContext } from "react";

/**
 * How the pictures with reserved space (generated media, attachments) load.
 * Only the newest message's load at once, so opening a long chat does not
 * download every one. A picture of unknown size (in Markdown) is never lazy.
 * Outside a provider pictures load at once.
 */
const ImageLoadingContext = createContext<"eager" | "lazy">("eager");

export const ImageLoadingProvider = ImageLoadingContext.Provider;

export const useImageLoading = (): "eager" | "lazy" =>
  useContext(ImageLoadingContext);
