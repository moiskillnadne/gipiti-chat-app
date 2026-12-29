import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { YandexMetrika } from "@/components/yandex-metrika";

const { inlineScripts } = vi.hoisted(() => ({
  inlineScripts: [] as string[],
}));

vi.mock("next/script", () => ({
  default: (props: { dangerouslySetInnerHTML?: { __html: string } }) => {
    if (props.dangerouslySetInnerHTML) {
      inlineScripts.push(props.dangerouslySetInnerHTML.__html);
    }
    return null;
  },
}));

const runInitScript = (readyState: "loading" | "complete") => {
  renderToStaticMarkup(createElement(YandexMetrika));
  const script = { classList: { add: vi.fn() } };
  const querySelectorAll = vi.fn(() => [script]);
  const listeners = new Map<string, () => void>();
  const window = {
    addEventListener: (type: string, listener: () => void) =>
      listeners.set(type, listener),
  };

  runInNewContext(inlineScripts.at(-1) ?? "", {
    window,
    document: { readyState, querySelectorAll, referrer: "" },
    location: { href: "https://gipiti.ru/account/memory" },
    ym: vi.fn(),
  });

  return { script, querySelectorAll, listeners };
};

describe("the counter's init script and the page's inline scripts", () => {
  it("hides them at load, when Next's data is all in the page", () => {
    const { script, querySelectorAll, listeners } = runInitScript("loading");
    const callsBeforeLoad = script.classList.add.mock.calls.length;

    listeners.get("load")?.();

    expect(callsBeforeLoad).toBe(0);
    expect(querySelectorAll).toHaveBeenCalledWith("script:not([src])");
    expect(script.classList.add).toHaveBeenCalledWith("ym-hide-content");
  });

  it("hides them at once when the page has already loaded", () => {
    const { script } = runInitScript("complete");

    expect(script.classList.add).toHaveBeenCalledWith("ym-hide-content");
  });
});
