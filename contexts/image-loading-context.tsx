"use client";

import { createContext, useContext } from "react";

/**
 * How the pictures of a message load. Only the newest message's pictures load
 * at once, so opening a long chat does not download every picture in it.
 * Outside a provider (the blog) pictures load as the browser defaults.
 */
const ImageLoadingContext = createContext<"eager" | "lazy">("eager");

export const ImageLoadingProvider = ImageLoadingContext.Provider;

export const useImageLoading = (): "eager" | "lazy" =>
  useContext(ImageLoadingContext);
