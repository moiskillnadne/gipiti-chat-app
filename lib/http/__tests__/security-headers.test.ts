import { describe, expect, it } from "vitest";

import { SECURITY_HEADER_RULES } from "@/lib/http/security-headers";

const headers = SECURITY_HEADER_RULES.flatMap((rule) => rule.headers);

const readHeader = (key: string): string | undefined =>
  headers.find((header) => header.key === key)?.value;

describe("SECURITY_HEADER_RULES", () => {
  it("should set each header once", () => {
    expect(headers.map((header) => header.key)).toEqual([
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Content-Security-Policy",
    ]);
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
