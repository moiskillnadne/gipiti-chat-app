import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { TokenForm } from "@/app/account/integrations/_components/token-form";

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialogCancel: () => null,
  AlertDialogFooter: ({ children }: { children: ReactNode }) => children,
}));

const HIDDEN_FORM_PATTERN = /^<div class="ym-hide-content"><form/;
const UNRECORDED_INPUT_PATTERN = /<input[^>]*class="[^"]*ym-disable-keys/;
const PASSWORD_INPUT_PATTERN = /<input[^>]*type="password"/;
const DESCRIBED_BY_PATTERN = /aria-describedby="([^"]+)"/;

const render = (isRefused: boolean): string =>
  renderToStaticMarkup(
    createElement(TokenForm, {
      serviceName: "MPStats",
      token: "secret-token",
      isPending: false,
      isRefused,
      inputRef: { current: null },
      onChange: vi.fn(),
      onSubmit: vi.fn(),
    })
  );

describe("what Webvisor may record of a pasted token", () => {
  it("hides the whole form", () => {
    const markup = render(false);

    expect(markup).toMatch(HIDDEN_FORM_PATTERN);
    expect(markup.endsWith("</form></div>")).toBe(true);
  });

  it("records no keystrokes and hides what is typed", () => {
    const markup = render(false);

    expect(markup).toMatch(UNRECORDED_INPUT_PATTERN);
    expect(markup).toMatch(PASSWORD_INPUT_PATTERN);
    expect(markup).toContain('autoComplete="off"');
  });

  it("links the refusal to the field", () => {
    const markup = render(true);

    const errorId = markup.match(DESCRIBED_BY_PATTERN)?.[1];
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain(`id="${errorId}" role="alert"`);
  });
});
