import { type NextRequest, NextResponse } from "next/server";
import { readEnabledIntegrations } from "@/server/http/read-enabled-integrations";
import { auth } from "@/server/modules/auth/next-auth";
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
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user?.id) {
    return redirectWithoutTrace("/login");
  }
  const enabledProviders = await readEnabledIntegrations(session.user.id);
  if (enabledProviders.size === 0) {
    return redirectWithoutTrace("/chat");
  }

  const params = request.nextUrl.searchParams;
  const result = await finishConnection(
    session.user.id,
    {
      state: params.get("state"),
      code: params.get("code"),
      error: params.get("error"),
      issuer: params.get("iss"),
    },
    enabledProviders
  );

  return redirectWithoutTrace(
    result.kind === "connected"
      ? `${PAGE_PATH}?connected=${result.provider}`
      : `${PAGE_PATH}?failed=${result.reason}`
  );
}
