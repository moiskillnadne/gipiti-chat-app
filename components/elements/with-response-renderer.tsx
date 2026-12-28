"use client";

import type { ReactNode } from "react";

import { Response } from "./response";
import { registerResponse } from "./response-loader";

/**
 * For a page the server renders with messages: the renderer is part of the
 * page's own scripts, so the answers are there when React takes the HTML over.
 * A renderer still on its way at that moment would leave them as plain text.
 * It wraps the chat so that it renders, and registers, before the messages do.
 */
export const WithResponseRenderer = ({
  children,
}: {
  children: ReactNode;
}): ReactNode => {
  // In the render, not at module level: the same value every time, and it is
  // there on the server too before the first message renders.
  registerResponse(Response);

  return children;
};
