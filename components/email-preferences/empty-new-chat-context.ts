"use client";

import { createContext } from "react";

/**
 * True around the composer of a new chat with no messages yet, which is the one
 * place the question about the letters may stand. `components/chat.tsx` sets it;
 * any other composer reads the default.
 */
export const EmptyNewChatContext = createContext(false);
