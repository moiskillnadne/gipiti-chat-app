import type { NextRequest } from "next/server";

import {
  readAppReturnQuery,
  renderSignInPage,
  SIGN_IN_PAGE_HEADERS,
} from "@/server/modules/auth/external/app-return-page";

/**
 * A fallback page at the address the Android app names: the server sends no
 * code here, but an address that was typed or kept gets a sensible answer. A
 * route handler, not a page, so that no script of the site sees the address. It
 * reads no session and logs nothing.
 */
export function GET(request: NextRequest): Response {
  const result = readAppReturnQuery(request.nextUrl.searchParams);

  return new Response(renderSignInPage(result), {
    headers: SIGN_IN_PAGE_HEADERS,
  });
}
