import { isProductionDeployment } from "@/server/env";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Only production sends: a preview has a copy of production rows and a real
 * key. A Resend stand-in on this machine may be sent to from anywhere.
 */
export const isDeliveryAllowed = (): boolean => {
  if (isProductionDeployment) {
    return true;
  }
  const baseUrl = process.env.RESEND_BASE_URL;

  return Boolean(
    baseUrl &&
      URL.canParse(baseUrl) &&
      LOCAL_HOSTNAMES.has(new URL(baseUrl).hostname)
  );
};
