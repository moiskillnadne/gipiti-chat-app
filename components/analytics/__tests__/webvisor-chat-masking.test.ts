import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import Layout from "@/app/(chat)/layout";

const { passThrough } = vi.hoisted(() => ({
  passThrough: ({ children }: { children: ReactNode }): ReactNode => children,
}));

const SIDEBAR_WRAPPER = /<div[^>]*class="([^"]*group\/sidebar-wrapper[^"]*)"/;

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => null }),
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next-auth/react", () => ({ SessionProvider: passThrough }));
vi.mock("@/app/_components/analytics-identity-loader", () => ({
  AnalyticsIdentityLoader: () => null,
}));
vi.mock("@/app/account/_components/sidebar-account-link", () => ({
  SidebarAccountLink: () => null,
}));
vi.mock("@/components/app-sidebar", () => ({
  AppSidebar: () => "chat titles",
}));
vi.mock("@/components/paywall/paywall-provider", () => ({
  PaywallProvider: passThrough,
}));
vi.mock("@/contexts/blob-read-context", () => ({
  BlobReadProvider: passThrough,
}));
vi.mock("@/contexts/chat-moves-context", () => ({
  ChatMovesProvider: passThrough,
}));
vi.mock("@/contexts/external-images-context", () => ({
  OwnFileHostProvider: passThrough,
}));
vi.mock("@/contexts/project-context", () => ({ ProjectProvider: passThrough }));
vi.mock("@/contexts/web-search-context", () => ({
  WebSearchProvider: passThrough,
}));
vi.mock("@/server/http/record-user-activity", () => ({
  recordUserActivity: vi.fn(),
}));
vi.mock("@/server/integrations/blob/blob-config", () => ({
  resolveOwnBlobHost: () => null,
}));
vi.mock("@/server/integrations/blob/blob-read-front", () => ({
  getBlobReadFront: () => null,
}));
vi.mock("@/server/modules/auth/next-auth", () => ({
  auth: () => Promise.resolve(null),
}));

const renderLayout = async (): Promise<string> =>
  renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      await Layout({ children: "a message of the chat" })
    )
  );

describe("what Webvisor may record of the chat screens", () => {
  it("hides the wrapper of the sidebar and the page", async () => {
    const markup = await renderLayout();

    const wrapper = SIDEBAR_WRAPPER.exec(markup);
    const start = wrapper?.index ?? Number.POSITIVE_INFINITY;

    expect(wrapper?.[1].split(" ")).toContain("ym-hide-content");
    expect(markup.indexOf("chat titles")).toBeGreaterThan(start);
    expect(markup.indexOf("a message of the chat")).toBeGreaterThan(start);
  });

  it("puts the class on the body while the HTML is parsed", async () => {
    const markup = await renderLayout();

    expect(markup).toContain(
      '<script type="text/javascript">document.body.classList.add("ym-hide-content")</script>'
    );
  });
});
