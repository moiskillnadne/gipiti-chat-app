import { type NextRequest, NextResponse } from "next/server";

import {
  LINK_ACTIONS,
  type LinkAction,
  type LinkActionResponse,
} from "@/app/email/_lib/link-actions-api";
import {
  clearLinkCookie,
  LINK_COOKIE_NAME,
  LINK_HANDLED_COOKIE_NAME,
  setLinkCookie,
} from "@/app/email/_lib/link-cookie";
import { hasSameOriginProof } from "@/server/api/_kit/guards/csrf";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import {
  type LinkActionResult,
  readLink,
  resubscribeByLink,
  subscribeByLink,
  type UnsubscribeResult,
  unsubscribeByLink,
} from "@/server/modules/email-preferences/link-actions";

const STATUS_BY_KIND: Record<LinkActionResponse["kind"], number> = {
  done: 200,
  bad_link: 400,
  failed: 500,
};

const ACTION_RUNNERS: Record<
  LinkAction,
  (
    token: string,
    textVersion: string
  ) => Promise<LinkActionResult | UnsubscribeResult>
> = {
  unsubscribe: (token) => unsubscribeByLink(token, "email_link"),
  resubscribe: resubscribeByLink,
  subscribe: subscribeByLink,
};

const readField = (form: FormData | null, name: string): string => {
  const value = form?.get(name);

  return typeof value === "string" ? value : "";
};

/**
 * «Вернуть советы» is refused once it has worked, as on a second press or in
 * another tab. For the person that is no failure: they are subscribed.
 */
const readRestored = async (token: string): Promise<LinkActionResponse> => {
  const view = await readLink({ token, purpose: "unsubscribe" });

  return view?.isSubscribed
    ? { kind: "done", maskedEmail: view.maskedEmail }
    : { kind: "failed" };
};

const runAction = async (
  action: LinkAction,
  token: string,
  textVersion: string
): Promise<LinkActionResponse> => {
  try {
    const result = await ACTION_RUNNERS[action](token, textVersion);
    if (result.kind === "refused") {
      return result.reason === "no_recent_unsubscribe"
        ? await readRestored(token)
        : { kind: "failed" };
    }

    return result;
  } catch (error) {
    console.error(`[email-link] ${action} failed:`, describeErrorSafely(error));

    return { kind: "failed" };
  }
};

/** A form sent without JavaScript goes back to its page; a script reads JSON. */
const answer = (
  request: NextRequest,
  action: LinkAction,
  result: LinkActionResponse
): NextResponse => {
  const isScript = request.headers.get("accept")?.includes("application/json");
  const page =
    action === "subscribe" ? "/email/subscribe" : "/email/unsubscribe";
  const response = isScript
    ? NextResponse.json(result, { status: STATUS_BY_KIND[result.kind] })
    : new NextResponse(null, {
        status: 303,
        headers: {
          Location: result.kind === "failed" ? `${page}?failed=1` : page,
        },
      });

  response.headers.set("Cache-Control", "no-store");
  if (result.kind === "done") {
    setLinkCookie(response, LINK_HANDLED_COOKIE_NAME, "1");
  }
  if (result.kind === "bad_link") {
    clearLinkCookie(response, LINK_COOKIE_NAME);
  }

  return response;
};

/**
 * The actions of the pages behind the letters' links. The token comes from the
 * cookie `/email/open` set, and only a page of this site may ask.
 */
export const POST = async (request: NextRequest): Promise<NextResponse> => {
  if (!hasSameOriginProof(request)) {
    return NextResponse.json({ kind: "failed" }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const action = LINK_ACTIONS.find(
    (name) => name === readField(form, "action")
  );
  if (!action) {
    return NextResponse.json({ kind: "failed" }, { status: 400 });
  }

  const token = request.cookies.get(LINK_COOKIE_NAME)?.value ?? "";
  const result = await runAction(action, token, readField(form, "textVersion"));

  return answer(request, action, result);
};
