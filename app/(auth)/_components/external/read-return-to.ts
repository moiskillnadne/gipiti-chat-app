import { getSafeRedirectPath } from "@/lib/auth/safe-redirect-path";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

/** The `callbackUrl` of `/login` or `/register` as a path on this site. */
export const readReturnTo = (
  callbackUrl: string | string[] | undefined
): string | null =>
  typeof callbackUrl === "string" && callbackUrl
    ? getSafeRedirectPath(callbackUrl, getAppOrigin())
    : null;
