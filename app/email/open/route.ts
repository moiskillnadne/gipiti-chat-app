import { type NextRequest, NextResponse } from "next/server";

import { readLinkPurpose } from "@/server/modules/email-preferences/link-actions";

import {
  clearLinkCookie,
  LINK_COOKIE_NAME,
  LINK_HANDLED_COOKIE_NAME,
  setLinkCookie,
} from "../_lib/link-cookie";

/**
 * Where a letter's links land. The token goes from the address into a cookie,
 * so that no page address, and so no analytics or error log, ever holds it.
 * Writes nothing: mail programs open links by themselves.
 */
export const GET = (request: NextRequest): NextResponse => {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const purpose = readLinkPurpose(token);
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location:
        purpose === "subscribe" ? "/email/subscribe" : "/email/unsubscribe",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });

  if (purpose) {
    setLinkCookie(response, LINK_COOKIE_NAME, token);
  } else {
    clearLinkCookie(response, LINK_COOKIE_NAME);
  }
  clearLinkCookie(response, LINK_HANDLED_COOKIE_NAME);

  return response;
};
