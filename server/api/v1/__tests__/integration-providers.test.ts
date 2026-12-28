import { describe, expect, it } from "vitest";

import messages from "@/messages/ru.json" with { type: "json" };
import { KNOWN_INTEGRATION_PROVIDERS } from "@/server/api/v1/_schemas/integration";
import { INTEGRATION_PROVIDER_IDS } from "@/server/modules/integrations/catalog";

describe.each(INTEGRATION_PROVIDER_IDS)("integration %s", (provider) => {
  it("is a known provider of the API", () => {
    expect(KNOWN_INTEGRATION_PROVIDERS).toContain(provider);
  });

  it("has a description for the account section", () => {
    expect(messages.integrations.services).toHaveProperty(provider);
  });
});
