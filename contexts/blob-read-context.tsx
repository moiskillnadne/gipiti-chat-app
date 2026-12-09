"use client";

import { createContext, type ReactNode, useCallback, useContext } from "react";
import { type BlobReadFront, toBlobReadUrl } from "@/lib/blob/blob-read-url";

const BlobReadContext = createContext<BlobReadFront | null>(null);

/**
 * Tells the subtree where to read our store's files from for a visitor behind
 * the proxy (`null`: read from the store directly).
 */
export function BlobReadProvider({
  front,
  children,
}: {
  front: BlobReadFront | null;
  children: ReactNode;
}) {
  return (
    <BlobReadContext.Provider value={front}>
      {children}
    </BlobReadContext.Provider>
  );
}

/**
 * Maps a stored file URL to the address to display or download it from. Use
 * it only in `src`/`href`/`fetch`; never on a value that is stored, compared
 * or sent to the server. Without a provider it returns the URL unchanged.
 */
export function useBlobReadUrl(): (url: string) => string {
  const front = useContext(BlobReadContext);

  return useCallback((url: string) => toBlobReadUrl(url, front), [front]);
}
