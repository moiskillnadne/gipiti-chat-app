import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { IntegrationRow } from "@/app/account/integrations/_components/integration-row";
import { TokenDialog } from "@/app/account/integrations/_components/token-dialog";
import { IntegrationIcon } from "@/components/integrations/integration-icon";
import { ToolRunRenderer } from "@/components/tool-run-renderer";
import messages from "@/messages/ru.json" with { type: "json" };
import {
  getIntegrationProvider,
  INTEGRATION_PROVIDER_IDS,
  type IntegrationProviderId,
  isTokenProvider,
} from "@/server/modules/integrations/catalog";

vi.mock("@/components/elements/response", () => ({ Response: () => null }));
// A dialog is drawn in a portal, which a server render leaves out.
vi.mock("@/components/ui/alert-dialog", () => {
  const Plain = ({ children }: { children?: ReactNode }) => children ?? null;

  return {
    AlertDialog: Plain,
    AlertDialogCancel: Plain,
    AlertDialogContent: Plain,
    AlertDialogDescription: Plain,
    AlertDialogFooter: Plain,
    AlertDialogHeader: Plain,
    AlertDialogTitle: Plain,
  };
});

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
        connectMethod: "consent",
        tokenPageUrl: null,
        accessAfterDisconnect: "ended",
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

const TOKEN_PROVIDER_IDS = INTEGRATION_PROVIDER_IDS.filter((id) =>
  isTokenProvider(getIntegrationProvider(id))
);

const renderTokenDialog = (provider: IntegrationProviderId): string =>
  renderToStaticMarkup(
    createElement(TokenDialog, {
      dialog: {
        target: {
          provider,
          name: getIntegrationProvider(provider).name,
          status: "not_connected",
          accountLabel: null,
          connectedAt: null,
          connectMethod: "token",
          tokenPageUrl: "https://token.test/",
          accessAfterDisconnect: "kept",
        },
        isOpen: true,
        token: "",
        isPending: false,
        isRefused: false,
        inputRef: { current: null },
        open: vi.fn(),
        close: vi.fn(),
        setToken: vi.fn(),
        submit: vi.fn(),
        restoreFocus: vi.fn(),
      },
    })
  );

describe.each(TOKEN_PROVIDER_IDS)("token integration %s", (provider) => {
  it("says in the dialog where to take the token", () => {
    const steps: Record<string, string> = messages.integrations.token.steps;

    expect(steps[provider]).toBeTruthy();
    expect(renderTokenDialog(provider)).toContain(
      steps[provider]?.split("\n")[0]
    );
    expect(renderTokenDialog(provider)).toContain('rel="noopener noreferrer"');
  });
});

describe("the link to the page of a token", () => {
  it.each([
    ["yandex_disk", messages.integrations.token.getToken],
    ["mpstats", "Открыть MPStats"],
  ] as const)("of %s reads %j", (provider, text) => {
    expect(renderTokenDialog(provider)).toContain(`>${text}</a>`);
  });
});

describe("where the token of a service is revoked", () => {
  it("is Yandex ID for Yandex Disk", () => {
    expect(renderTokenDialog("yandex_disk")).toContain(
      "Отозвать его можно в Яндекс ID, раздел «Доступы к данным»."
    );
  });

  it("is the service itself for MPStats", () => {
    expect(renderTokenDialog("mpstats")).toContain(
      "Отозвать его можно в самом сервисе."
    );
  });
});

describe("the icons of the services", () => {
  it("are all different", () => {
    const icons = INTEGRATION_PROVIDER_IDS.map(renderIcon);

    expect(new Set(icons).size).toBe(INTEGRATION_PROVIDER_IDS.length);
  });
});
