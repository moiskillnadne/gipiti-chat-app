"use client";

import { createContext, type ReactNode, useContext } from "react";

const AnswerStepsContext = createContext(false);

/** Whether the account sees the compact line in place of the tool-run card. */
export function AnswerStepsProvider({
  isEnabled,
  children,
}: {
  isEnabled: boolean;
  children: ReactNode;
}) {
  return (
    <AnswerStepsContext.Provider value={isEnabled}>
      {children}
    </AnswerStepsContext.Provider>
  );
}

export const useIsAnswerStepsEnabled = (): boolean =>
  useContext(AnswerStepsContext);
