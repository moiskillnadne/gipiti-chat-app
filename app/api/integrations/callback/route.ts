import { type NextRequest, NextResponse } from "next/server";
import { readEnabledIntegrations } from "@/server/http/read-enabled-integrations";
import { auth } from "@/server/modules/auth/next-auth";
import {
  buildAppReturnUrl,
  readAppReturnAddress,
} from "@/server/modules/integrations/app-return";
import { finishConnection } from "@/server/modules/integrations/finish-connection";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

// The code exchange, the first connection and the list of tools.
export const maxDuration = 60;

const PAGE_PATH = "/account/integrations";

/** The address had a one-time code in it: it must not be kept or passed on. */
const redirectWithoutTrace = (path: string): NextResponse => {
  const response = NextResponse.redirect(new URL(path, getAppOrigin()), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");

  return response;
};

/**
 * Where a service's consent screen sends the user back. The page only gets a
 * code of ours in its address, never anything the service wrote.
 *
 * An attempt of the app is only passed on to the app, sealed: this request may
 * come from anyone's browser, so no session is read and nothing is finished.
 * With no user there is no flag to ask: `isAppIntegrationReturnEnabled` is
 * checked at the completion, without which nothing is connected.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const callbackParams = {
    state: params.get("state"),
    code: params.get("code"),
    error: params.get("error"),
    issuer: params.get("iss"),
  };
  const appAddress = readAppReturnAddress(callbackParams.state);
  if (appAddress) {
    return redirectWithoutTrace(buildAppReturnUrl(appAddress, callbackParams));
  }

  const session = await auth();
  if (!session?.user?.id) {
    return redirectWithoutTrace("/login");
  }
  const enabledProviders = await readEnabledIntegrations(session.user.id);
  if (enabledProviders.size === 0) {
    return redirectWithoutTrace("/chat");
  }

  const result = await finishConnection(
    session.user.id,
    callbackParams,
    enabledProviders,
    "website"
  );

  return redirectWithoutTrace(
    result.kind === "connected"
      ? `${PAGE_PATH}?connected=${result.provider}`
      : `${PAGE_PATH}?failed=${result.reason}`
  );
}
