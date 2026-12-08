import type { ApiKey } from "@/server/db/schema";
import { listApiKeysOfUser } from "@/server/modules/api-keys/queries/list-api-keys-of-user";

/** Every key of the user, newest first, revoked and expired included. */
export const listApiKeys = (userId: string): Promise<ApiKey[]> =>
  listApiKeysOfUser(userId);
