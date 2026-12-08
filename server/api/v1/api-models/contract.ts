import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  serviceUnavailableError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import { apiKeyForbiddenWithReason } from "@/server/api/v1/_schemas/api-key-errors";
import { apiModelListSchema } from "@/server/api/v1/_schemas/api-model";

export const apiModelsContract = {
  list: oc
    .errors({
      ...unauthorizedError,
      ...apiKeyForbiddenWithReason,
      ...serviceUnavailableError,
    })
    .route({
      method: "GET",
      path: "/api-models",
      spec: callerAccess("required"),
      summary: "Models the public API serves, with prices",
      description: [
        "Prices per million tokens in the account's currency, the provider's price times the API markup, rounded up. Needs an access token or a browser session; an API key is not accepted here.",
        "",
        "403 `api_keys_unavailable` when the feature is off for the account. 503 when the provider's price list cannot be read.",
      ].join("\n"),
      tags: ["api-keys"],
    })
    .output(apiModelListSchema),
};
