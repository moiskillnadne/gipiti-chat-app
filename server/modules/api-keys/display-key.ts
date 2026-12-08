import type { ApiKey } from "@/server/db/schema";

/** The masked form a list shows: `sk-gipiti-Xk3f…a91Q`. */
export const formatDisplayKey = ({
  keyPrefix,
  keyLast4,
}: Pick<ApiKey, "keyPrefix" | "keyLast4">): string =>
  `${keyPrefix}…${keyLast4}`;
