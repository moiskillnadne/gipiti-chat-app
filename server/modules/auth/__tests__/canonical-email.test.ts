import { describe, expect, it } from "vitest";
import { canonicalizeEmail } from "@/server/modules/auth/canonical-email";

describe("canonicalizeEmail", () => {
  it.each([
    ["john@gmail.com", "john@gmail.com"],
    ["J.o.hn@gmail.com", "john@gmail.com"],
    ["j.o.hn+shop@gmail.com", "john@gmail.com"],
    ["john@googlemail.com", "john@gmail.com"],
    ["jo.hn@GoogleMail.com", "john@gmail.com"],
    ["  John@Gmail.com  ", "john@gmail.com"],
    ["john.doe@yandex.ru", "john-doe@yandex.ru"],
    ["john.doe@ya.ru", "john-doe@yandex.ru"],
    ["john.doe+x@yandex.com", "john-doe@yandex.ru"],
    ["john@yandex.by", "john@yandex.ru"],
    ["john@yandex.kz", "john@yandex.ru"],
    ["john@yandex.ua", "john@yandex.ru"],
    ["john.doe@mail.ru", "john.doe@mail.ru"],
    ["john.doe+tag@mail.ru", "john.doe@mail.ru"],
    ["+tag@example.com", "@example.com"],
    ["a@b@gmail.com", "a@b@gmail.com"],
    ["no-at-sign", "no-at-sign"],
    ["  NO-AT  ", "no-at"],
  ])("turns %s into %s", (input, expected) => {
    expect(canonicalizeEmail(input)).toBe(expected);
  });
});
