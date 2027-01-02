import type { NextResponse } from "next/server";

import { isDevelopmentEnvironment } from "@/server/env";

/** The token of the letter's link, moved out of the address. */
export const LINK_COOKIE_NAME = "gipiti_email_link";
/**
 * Set once the page has done its action for this opening of a link, so that a
 * reload does not unsubscribe again somebody who took the unsubscribe back.
 */
export const LINK_HANDLED_COOKIE_NAME = "gipiti_email_link_handled";
const LINK_COOKIE_MAX_AGE_SECONDS = 60 * 60;

export const setLinkCookie = (
  response: NextResponse,
  name: string,
  value: string
): void => {
  response.cookies.set({
    name,
    value,
    maxAge: LINK_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !isDevelopmentEnvironment,
  });
};

export const clearLinkCookie = (response: NextResponse, name: string): void => {
  response.cookies.set({ name, value: "", maxAge: 0, path: "/" });
};
