import { describe, expect, it } from "vitest";

import {
  CONSENT_TEXT_VERSIONS,
  CONSENT_TEXTS,
  type ConsentWording,
  isConsentTextVersion,
} from "@/lib/email-preferences/consent-text";
import messages from "@/messages/ru.json" with { type: "json" };

const { verify, banner, account, page } = messages.emailPreferences;

/** The strings each screen shows around the consent. */
const SHOWN: Record<ConsentWording, string[]> = {
  checkbox: [verify.label, verify.description],
  banner: [banner.title, banner.description, banner.action],
  account: [account.group, account.row, account.description, account.noteOff],
  subscribe_page: [
    page.question.title,
    page.question.text,
    page.question.action,
  ],
  resubscribe: [
    page.unsubscribed.title,
    page.unsubscribed.text,
    page.unsubscribed.question,
    page.unsubscribed.action,
  ],
};

const WORDINGS = Object.keys(CONSENT_TEXT_VERSIONS) as ConsentWording[];

describe("the consent wording", () => {
  it.each(WORDINGS)(
    "%s: the current version is what the screen shows (add a new version after an edit)",
    (wording) => {
      const current = CONSENT_TEXTS[CONSENT_TEXT_VERSIONS[wording]];

      expect(current).toEqual({ wording, lines: SHOWN[wording] });
    }
  );

  it("fits every version into the column that stores it", () => {
    const tooLong = Object.keys(CONSENT_TEXTS).filter(
      (version) => version.length > 32
    );

    expect(tooLong).toEqual([]);
  });

  it("knows a version only under its own wording", () => {
    const version = CONSENT_TEXT_VERSIONS.checkbox;

    expect(isConsentTextVersion(version, "checkbox")).toBe(true);
    expect(isConsentTextVersion(version, "banner")).toBe(false);
    expect(isConsentTextVersion("toString", "checkbox")).toBe(false);
    expect(isConsentTextVersion("checkbox-1999-01-01", "checkbox")).toBe(false);
  });
});
