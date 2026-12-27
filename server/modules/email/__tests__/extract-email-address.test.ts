import { describe, expect, it } from "vitest";

import { extractEmailAddress } from "@/server/modules/email/extract-email-address";

describe("extractEmailAddress", () => {
  it.each([
    ["user@example.test", "user@example.test"],
    [" User@Example.TEST ", "user@example.test"],
    ["Jane Doe <Jane@Example.test>", "jane@example.test"],
    ['"a <b@other.test>" <jane@example.test>', "jane@example.test"],
  ])("reads the address of %s", (sender, expected) => {
    // Act
    const address = extractEmailAddress(sender);

    // Assert
    expect(address).toBe(expected);
  });
});
