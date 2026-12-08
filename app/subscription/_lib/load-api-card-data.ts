import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { createServerCaller } from "@/server/api/_kit/server-caller";

export type ApiCardData = {
  /** How many active keys the account holds; null when it could not be read. */
  activeKeyCount: number | null;
};

/**
 * What the "API" card of the balance page needs, or `null` when the card
 * is not shown (the feature is off for this visitor). It never throws: the
 * card is an extra, and a failure here must not take the balance page down.
 */
export const loadApiCardData = async (): Promise<ApiCardData | null> => {
  if (!(await checkApiKeysFlag())) {
    return null;
  }

  try {
    const list = await createServerCaller().me.apiKeys.list();
    if (list.access.state === "disabled") {
      return null;
    }

    return { activeKeyCount: list.summary.activeCount };
  } catch (error) {
    console.error("[api-keys] Could not read the keys for the API card", error);

    return { activeKeyCount: null };
  }
};
