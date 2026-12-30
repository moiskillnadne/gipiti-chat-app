import type { NextRequest } from "next/server";

import { GET as handleAuthGet } from "@/server/modules/auth/next-auth";
import { withoutLateSessionCookie } from "@/server/modules/auth/session-read-cookie";

// biome-ignore lint/performance/noBarrelFile: Required
export { POST } from "@/server/modules/auth/next-auth";

const SESSION_READ_PATH = "/api/auth/session";

export const GET = async (request: NextRequest): Promise<Response> => {
  const response = await handleAuthGet(request);

  return request.nextUrl.pathname === SESSION_READ_PATH
    ? await withoutLateSessionCookie(request, response)
    : response;
};
