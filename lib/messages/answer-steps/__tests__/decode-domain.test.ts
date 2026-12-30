import { describe, expect, it } from "vitest";
import { decodeDomain } from "../decode-domain";

/** What the URL parser makes of a domain: its Punycode form. */
const toAscii = (domain: string): string =>
  new URL(`https://${domain}`).hostname;

describe("decodeDomain", () => {
  it.each([
    "сайт.рф",
    "президент.рф",
    "мой-сайт.ru",
    "новости.москва",
    "ёлки2025.рус",
    "www.банк.ru",
  ])("reads %s back from its Punycode", (domain) => {
    expect(decodeDomain(toAscii(domain))).toBe(domain);
  });

  it.each(["example.com", "xn--mnchen-3ya.de", "xn--!!.ru", "xn--.ru"])(
    "leaves %s as it is",
    (domain) => {
      expect(decodeDomain(domain)).toBe(domain);
    }
  );
});
