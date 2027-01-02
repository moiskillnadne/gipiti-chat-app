import { describe, expect, it } from "vitest";

import { SIGN_IN_PAGE_CONTENT_SECURITY_POLICY } from "@/lib/app-links/sign-in-page-policy";
import { SECURITY_HEADER_RULES } from "@/lib/http/security-headers";

const headers = SECURITY_HEADER_RULES.flatMap((rule) => rule.headers);

const readHeader = (key: string): string | undefined =>
  headers.find((header) => header.key === key)?.value;

describe("SECURITY_HEADER_RULES", () => {
  it("should keep the integration callback's address to itself", () => {
    expect(SECURITY_HEADER_RULES.at(-1)).toEqual({
      source: "/api/integrations/callback",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    });
  });

  it("should keep the addresses of a sign-in through a service to itself", () => {
    expect(SECURITY_HEADER_RULES).toContainEqual({
      source: "/api/sign-in/:provider/:step(start|callback)",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    });
  });

  it.each(["/email/:path*", "/api/email/:path*"])(
    "should keep the addresses of the letters' links to itself (%s)",
    (source) => {
      const index = SECURITY_HEADER_RULES.findIndex(
        (rule) => rule.source === source
      );

      // A later rule wins over the site's.
      expect(index).toBeGreaterThan(1);
      expect(SECURITY_HEADER_RULES[index]?.headers).toEqual([
        { key: "Referrer-Policy", value: "no-referrer" },
      ]);
    }
  );

  it("should give the app's sign-in page its own policy after the site's", () => {
    const index = SECURITY_HEADER_RULES.findIndex(
      (rule) => rule.source === "/app/sign-in"
    );

    // A later rule wins.
    expect(index).toBeGreaterThan(1);
    expect(SECURITY_HEADER_RULES[index]?.headers).toEqual([
      { key: "Referrer-Policy", value: "no-referrer" },
      {
        key: "Content-Security-Policy",
        value: SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
      },
    ]);
  });

  it.each([
    ["/api/sign-in/:provider/callback", undefined],
    [
      "/api/sign-in/:provider/start",
      [{ type: "query", key: "purpose", value: "app" }],
    ],
  ])(
    "should give %s, which may answer the app with its page, the page's policy",
    (source, has) => {
      const index = SECURITY_HEADER_RULES.findIndex(
        (rule) => rule.source === source
      );

      // A later rule wins over the site's.
      expect(index).toBeGreaterThan(1);
      expect(SECURITY_HEADER_RULES[index]?.has).toEqual(has);
      expect(SECURITY_HEADER_RULES[index]?.headers).toEqual([
        { key: "Referrer-Policy", value: "no-referrer" },
        {
          key: "Content-Security-Policy",
          value: SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
        },
      ]);
    }
  );

  it.each([
    "https://metrika.yandex.ru",
    "https://metrika.yandex.com",
    "https://metrica.yandex.com",
    "https://metrica.yandex.ru",
    "https://metrika.ya.ru",
  ])("should let %s frame a page", (host) => {
    expect(readHeader("Content-Security-Policy")?.split(" ")).toContain(host);
  });

  it("should stop sniffing and trim the referrer", () => {
    expect(readHeader("X-Content-Type-Options")).toBe("nosniff");
    expect(readHeader("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin"
    );
  });

  it("should limit plugins, the base address and who may frame a page", () => {
    const directives = readHeader("Content-Security-Policy")?.split("; ");

    expect(directives?.slice(0, 2)).toEqual([
      "object-src 'none'",
      "base-uri 'self'",
    ]);
    expect(directives?.[2]).toContain("frame-ancestors 'self' https://");
    expect(directives?.[2]).toContain("https://*.webvisor.com");
    expect(directives).toHaveLength(3);
  });
});
