import { describe, expect, it } from "vitest";
import { maskEmail } from "@/server/modules/email/mask-email";

describe("maskEmail", () => {
  it.each([
    ["john.doe@gmail.com", "j***@gmail.com"],
    ["a@b.ru", "a***@b.ru"],
    ["no-at-sign", "***"],
    ["@gmail.com", "***"],
    ["", "***"],
  ])("masks %s as %s", (input, expected) => {
    expect(maskEmail(input)).toBe(expected);
  });
});
