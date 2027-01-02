import { type NextRequest, NextResponse } from "next/server";
import { isOneClickLimited } from "@/app/api/email/_lib/one-click-limit";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { unsubscribeByLink } from "@/server/modules/email-preferences/link-actions";

const readToken = (request: NextRequest): string =>
  request.nextUrl.searchParams.get("token") ?? "";

const answer = (status: number): NextResponse =>
  new NextResponse(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

/**
 * One-click unsubscribe (RFC 8058), the address of `List-Unsubscribe`. A mail
 * provider's server calls it: no cookie, no sign-in, no redirect and no origin
 * check. The token is the whole proof, so the body is not read.
 */
export const POST = async (request: NextRequest): Promise<NextResponse> => {
  if (await isOneClickLimited(request.headers)) {
    return answer(429);
  }

  try {
    const result = await unsubscribeByLink(readToken(request), "one_click");
    if (result.kind === "done") {
      return answer(200);
    }

    return answer(result.kind === "bad_link" ? 400 : 500);
  } catch (error) {
    console.error(
      "[email-link] one-click unsubscribe failed:",
      describeErrorSafely(error)
    );

    return answer(500);
  }
};

/** A mail program that opens the address instead: on to the page. */
export const GET = (request: NextRequest): NextResponse => {
  const query = new URLSearchParams({ token: readToken(request) });

  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: `/email/open?${query.toString()}`,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
};
