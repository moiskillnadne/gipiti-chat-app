import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { IntegrationRow } from "@/app/account/integrations/_components/integration-row";
import { IntegrationIcon } from "@/components/integrations/integration-icon";
import { ToolRunRenderer } from "@/components/tool-run-renderer";
import messages from "@/messages/ru.json" with { type: "json" };
import {
  getIntegrationProvider,
  INTEGRATION_PROVIDER_IDS,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";

vi.mock("@/components/elements/response", () => ({ Response: () => null }));

/**
 * The client keeps its own lists of services, each with a silent fallback for a
 * name it does not know. Every service of the catalog has to be in all of them.
 */

const renderIcon = (provider: string): string =>
  renderToStaticMarkup(createElement(IntegrationIcon, { provider }));

const renderRow = (provider: IntegrationProviderId): string =>
  renderToStaticMarkup(
    createElement(IntegrationRow, {
      integration: {
        provider,
        name: getIntegrationProvider(provider).name,
        status: "not_connected",
        accountLabel: null,
        connectedAt: null,
      },
      canConnect: true,
      isBusy: false,
      isAnyBusy: false,
      onConnect: vi.fn(),
      onDisconnect: vi.fn(),
    })
  );

const renderToolStep = (service: string): string =>
  renderToStaticMarkup(
    createElement(ToolRunRenderer, {
      group: {
        type: "run-group",
        parts: [
          {
            type: "tool-findIntegrationTools",
            toolCallId: "c1",
            state: "output-available",
            input: { service },
            output: {},
          },
        ],
      } as never,
      isMessageLoading: false,
      isLastAssistantMessage: false,
    })
  );

describe.each(INTEGRATION_PROVIDER_IDS)("integration %s", (provider) => {
  it("has its own icon", () => {
    expect(renderIcon(provider)).not.toBe(renderIcon("unknown-service"));
  });

  it("has its description in the row of the account section", () => {
    expect(renderRow(provider)).toContain(
      messages.integrations.services[provider]
    );
  });

  it("is named by its product name in the steps of an answer", () => {
    expect(renderToolStep(provider)).toContain(
      getIntegrationProvider(provider).name
    );
  });
});

describe("the icons of the services", () => {
  it("are all different", () => {
    const icons = INTEGRATION_PROVIDER_IDS.map(renderIcon);

    expect(new Set(icons).size).toBe(INTEGRATION_PROVIDER_IDS.length);
  });
});
