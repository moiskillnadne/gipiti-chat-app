"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  readWebSearchCookie,
  writeWebSearchCookie,
} from "@/lib/chat/composer-cookies";

type WebSearchContextValue = {
  isWebSearchEnabled: boolean;
  setIsWebSearchEnabled: (enabled: boolean) => void;
  toggleWebSearch: () => void;
};

const WebSearchContext = createContext<WebSearchContextValue | undefined>(
  undefined
);

export function WebSearchProvider({
  children,
  initialEnabled,
}: {
  children: ReactNode;
  initialEnabled: boolean;
}) {
  const [isWebSearchEnabled, setEnabledState] = useState(initialEnabled);

  // The router may restore this layout from its cache (back and forward) with
  // the value of an earlier request; the cookie is the current choice.
  useEffect(() => {
    setEnabledState(readWebSearchCookie());
  }, []);

  const setIsWebSearchEnabled = useCallback((enabled: boolean) => {
    setEnabledState(enabled);
    writeWebSearchCookie(enabled);
  }, []);

  const toggleWebSearch = useCallback(() => {
    setIsWebSearchEnabled(!isWebSearchEnabled);
  }, [isWebSearchEnabled, setIsWebSearchEnabled]);

  const value = useMemo(
    () => ({ isWebSearchEnabled, setIsWebSearchEnabled, toggleWebSearch }),
    [isWebSearchEnabled, setIsWebSearchEnabled, toggleWebSearch]
  );

  return (
    <WebSearchContext.Provider value={value}>
      {children}
    </WebSearchContext.Provider>
  );
}

export function useWebSearch() {
  const context = useContext(WebSearchContext);
  if (context === undefined) {
    throw new Error("useWebSearch must be used within a WebSearchProvider");
  }
  return context;
}

export function useWebSearchRef() {
  const { isWebSearchEnabled } = useWebSearch();
  const webSearchEnabledRef = useRef(isWebSearchEnabled);

  useEffect(() => {
    webSearchEnabledRef.current = isWebSearchEnabled;
  }, [isWebSearchEnabled]);

  return { webSearchEnabledRef };
}
