"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

type MemoryFlag = {
  isEnabled: boolean;
  enable: () => void;
};

const ignore = (): void => {
  // Outside the provider nobody asks for the flag.
};

const MemoryFlagContext = createContext<MemoryFlag>({
  isEnabled: false,
  enable: ignore,
});

/**
 * Whether memory is on for the user, for client parts of the sidebar. The flag
 * is read on the server inside `<Suspense>`, so it arrives after the shell:
 * what renders only when it is on says so with `useEnableMemoryFlag`.
 */
export function MemoryFlagProvider({ children }: { children: ReactNode }) {
  const [isEnabled, setIsEnabled] = useState(false);
  const enable = useCallback(() => setIsEnabled(true), []);
  const value = useMemo(() => ({ isEnabled, enable }), [isEnabled, enable]);

  return (
    <MemoryFlagContext.Provider value={value}>
      {children}
    </MemoryFlagContext.Provider>
  );
}

export const useIsMemoryEnabled = (): boolean =>
  useContext(MemoryFlagContext).isEnabled;

export const useEnableMemoryFlag = (): void => {
  const { enable } = useContext(MemoryFlagContext);
  useEffect(() => {
    enable();
  }, [enable]);
};
