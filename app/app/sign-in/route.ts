import type { NextRequest } from "next/server";

import { renderSignInPage } from "@/app/app/sign-in/render-page";
import { SIGN_IN_PAGE_CONTENT_SECURITY_POLICY } from "@/lib/app-links/sign-in-page-policy";

/**
 * Where a sign-in of the Android app returns on a phone that did not verify
 * the link: a page that sends the person back to the app. A route handler, not
 * a page, so that no script of the site sees the address with its one-time
 * code. It reads no session and logs nothing.
 */
export function GET(request: NextRequest): Response {
  return new Response(renderSignInPage(request.nextUrl.searchParams), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
    },
  });
}
