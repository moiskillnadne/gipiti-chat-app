import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IntegrationRequestRow } from "@/app/account/integrations/_components/integration-request-row";
import { useIntegrationRequest } from "@/app/account/integrations/_components/use-integration-request";

vi.mock(
  "@/app/account/integrations/_components/use-integration-request",
  () => ({ useIntegrationRequest: vi.fn() })
);

const HIDDEN_WRAPPER_PATTERN = /<div class="ym-hide-content[ "]/;
const UNRECORDED_INPUT_PATTERN = /<input[^>]*class="[^"]*ym-disable-keys/;

const FORM_STATE = {
  value: "Secret CRM",
  setValue: vi.fn(),
  sentName: null,
  isPending: false,
  canSubmit: true,
  submit: vi.fn(),
  startAnother: vi.fn(),
  inputRef: { current: null },
  againRef: { current: null },
};

const render = (): string =>
  renderToStaticMarkup(createElement(IntegrationRequestRow));

/** The markup from the hidden wrapper on: it is the row's last child. */
const readHidden = (markup: string): string => {
  const start = markup.search(HIDDEN_WRAPPER_PATTERN);

  return start === -1 ? "" : markup.slice(start);
};

beforeEach(() => {
  vi.mocked(useIntegrationRequest).mockReturnValue(FORM_STATE);
});

describe("what Webvisor may record of a request for a service", () => {
  it("hides the form and the live region", () => {
    const hidden = readHidden(render());

    expect(hidden).toContain("<output");
    expect(hidden).toContain("<form");
    expect(hidden.endsWith("</div></li>")).toBe(true);
  });

  it("hides the name in the thanks", () => {
    vi.mocked(useIntegrationRequest).mockReturnValue({
      ...FORM_STATE,
      value: "",
      sentName: "Secret CRM",
    });

    const markup = render();

    expect(readHidden(markup)).toContain("Secret CRM");
    expect(markup.split("Secret CRM")).toHaveLength(2);
  });

  it("records no keystrokes in the field", () => {
    const markup = render();

    expect(markup).toMatch(UNRECORDED_INPUT_PATTERN);
  });
});
