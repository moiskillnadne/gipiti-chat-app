import { after } from "next/server";

import { isApiKeysEnabled } from "@/server/flags";
import { getClientIp } from "@/server/http/client-ip";
import type { PublicApiRequestDeps } from "@/server/modules/public-api/handle-models";

/**
 * The flag for the owner of a key, evaluated explicitly: a key caller has no
 * cookie for the flag SDK to read (as in the v1 api-keys router).
 */
const isApiKeysEnabledFor = (userId: string): Promise<boolean> =>
  isApiKeysEnabled.run({ identify: { user: { id: userId } } });

/** What every public route hands to its handler; `server/modules/` may not import `next`. */
export const buildPublicApiDeps = (request: Request): PublicApiRequestDeps => ({
  isEnabledForUser: isApiKeysEnabledFor,
  clientIp: getClientIp(request.headers),
  runAfterResponse: (task) => after(task),
});
