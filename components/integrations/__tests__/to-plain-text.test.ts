import { describe, expect, it } from "vitest";
import { toPlainText } from "@/components/integrations/to-plain-text";

describe("toPlainText", () => {
  it.each([
    ["**bold** and __strong__", "bold and strong"],
    ["an *aside* and `code_name`", "an aside and code_name"],
    ["**to [Bob](https://a.test/x?q=1)**", "to Bob (a.test)"],
    ["[google.com](https://evil.test/google.com)", "google.com (evil.test)"],
    ["## Heading\n- one\n* two\n1. three", "Heading\n- one\n* two\n1. three"],
    ["![chart](https://img.test/a.png)", "chart (img.test)"],
    ["[a [b] c](https://a.test/(x))", "a [b] c (a.test)"],
  ])("turns %j into words", (markdown, text) => {
    expect(toPlainText(markdown)).toBe(text);
  });

  it.each([
    "5 * 3 * 2",
    "snake__case__name and a*b*c",
    "https://a.test/__init__/*x*",
    "[note](not a link)",
    "[file](javascript:alert(1))",
    "** not closed",
    "a@b.test, my_file_name",
  ])("leaves %j as it is", (text) => {
    expect(toPlainText(text)).toBe(text);
  });
});
