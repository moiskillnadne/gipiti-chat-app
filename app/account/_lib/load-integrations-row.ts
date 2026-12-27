import { unstable_rethrow } from "next/navigation";

import { checkIntegrationsFlag } from "@/app/account/integrations/_lib/check-integrations-flag";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import type { IntegrationsRowData } from "./account-sections";

/**
 * What the «Интеграции» row reads; null when integrations are off for the
 * user. It never throws: a list that cannot be read leaves the row without a
 * value.
 */
export const loadIntegrationsRow =
  async (): Promise<IntegrationsRowData | null> => {
    if (!(await checkIntegrationsFlag())) {
      return null;
    }

    try {
      return {
        integrations: await createServerCaller().me.integrations.list(),
      };
    } catch (error) {
      // Next's own control flow is not a failure of the row.
      unstable_rethrow(error);
      console.error("[account] Could not read the integrations", error);

      return { integrations: null };
    }
  };
