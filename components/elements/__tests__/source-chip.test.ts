import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SourceChip } from "@/components/elements/tool-run";
import { ExternalImagesProvider } from "@/contexts/external-images-context";

const chip = {
  url: "https://example.com/page",
  domain: "example.com",
  faviconUrl: "https://icons.example.org/example.com",
};

const renderChip = (areBlocked: boolean, hasIcon: boolean): string =>
  renderToStaticMarkup(
    createElement(
      ExternalImagesProvider,
      { areBlocked } as ComponentProps<typeof ExternalImagesProvider>,
      createElement(SourceChip, {
        chip: hasIcon ? chip : { ...chip, faviconUrl: undefined },
      })
    )
  );

describe("SourceChip", () => {
  it("should draw the icon of the address", () => {
    expect(renderChip(false, true)).toContain("<img");
  });

  it.each([
    ["pictures from other sites are hidden", true, true],
    ["the call carries no icon", false, false],
  ])("should draw no icon when %s", (_name, areBlocked, hasIcon) => {
    const markup = renderChip(areBlocked, hasIcon);

    expect(markup).not.toContain("<img");
    expect(markup).toContain("example.com");
  });
});
