import { describe, expect, it } from "vitest";

import { GET } from "@/app/robots.txt/route";

describe("robots.txt", () => {
  it.each(["/api/", "/chat/", "/subscription", "/account", "/blog/preview"])(
    "keeps crawlers out of %s",
    async (path) => {
      // Act
      const body = await GET().text();

      // Assert
      expect(body).toContain(`\nDisallow: ${path}\n`);
    }
  );

  it("lets crawlers read the account deletion page", async () => {
    // Act
    const body = await GET().text();

    // Assert
    expect(body).toContain("\nAllow: /account-deletion\n");
  });
});
