"use client";

import { createContext, type ReactNode, useCallback, useContext } from "react";

const OwnFileHostContext = createContext<string | null>(null);
const BlockExternalImagesContext = createContext(false);

/** Names the host of our own file store for the subtree (`null`: unknown). */
export function OwnFileHostProvider({
  host,
  children,
}: {
  host: string | null;
  children: ReactNode;
}) {
  return (
    <OwnFileHostContext.Provider value={host}>
      {children}
    </OwnFileHostContext.Provider>
  );
}

/**
 * Whether pictures from other sites are hidden in the subtree. A browser asks
 * for a picture as soon as it is drawn, so an address written by the model can
 * carry data out. That matters in a chat that holds data of a connected
 * service: a letter in it may tell the model to write such an address.
 */
export function ExternalImagesProvider({
  areBlocked,
  children,
}: {
  areBlocked: boolean;
  children: ReactNode;
}) {
  return (
    <BlockExternalImagesContext.Provider value={areBlocked}>
      {children}
    </BlockExternalImagesContext.Provider>
  );
}

const isFileOn = (host: string | null, value: string): boolean => {
  try {
    const url = new URL(value);

    return url.protocol === "https:" && url.host === host;
  } catch {
    return false;
  }
};

/** Whether pictures from other sites are hidden here. */
export const useAreExternalImagesBlocked = (): boolean =>
  useContext(BlockExternalImagesContext);

/** Tells whether the picture may be drawn here. */
export const useIsImageShown = (): ((src: string) => boolean) => {
  const areBlocked = useContext(BlockExternalImagesContext);
  const ownHost = useContext(OwnFileHostContext);

  return useCallback(
    (src) => !areBlocked || isFileOn(ownHost, src),
    [areBlocked, ownHost]
  );
};
