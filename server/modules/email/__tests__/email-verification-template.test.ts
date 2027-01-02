import { describe, expect, it } from "vitest";
import { getEmailVerificationEmail } from "../templates/email-verification";

const CODE = "481205";
const CODE_DIGITS = /481|205/;

const render = () =>
  getEmailVerificationEmail({ code: CODE, appUrl: "https://example.test" });

describe("code letter", () => {
  it("keeps the code out of the subject and the preheader", () => {
    const { subject, preheader, html } = render();

    expect(subject).toBe("Код для подтверждения почты в GIPITI");
    expect(`${subject} ${preheader}`).not.toMatch(CODE_DIGITS);
    expect(html.indexOf(preheader)).toBeLessThan(html.indexOf("481"));
  });

  it("splits the code on screen and keeps it whole in the text", () => {
    const { html, text } = render();

    expect(html).toContain("481\u00a0205");
    expect(text).toContain(CODE);
    expect(text).not.toContain("481\u00a0205");
  });

  it("offers help and no unsubscribing", () => {
    const { html, text } = render();

    expect(html).toContain('href="mailto:support@gipiti.ru"');
    expect(text).toContain("Нужна помощь? support@gipiti.ru");
    expect(text).not.toContain("Отписаться");
  });
});
