import { describe, expect, it } from "vitest";

import {
  buildClosedNoticeCookie,
  EDITION_NOTICE,
  isEditionNoticeDue,
} from "../edition-notice";

const WHILE_SHOWN = new Date("2027-01-10T12:00:00+03:00");

describe("isEditionNoticeDue", () => {
  it("is due until the notice of this edition is closed", () => {
    expect(isEditionNoticeDue(undefined, WHILE_SHOWN)).toBe(true);
    expect(isEditionNoticeDue(EDITION_NOTICE.id, WHILE_SHOWN)).toBe(false);
  });

  it("is due again when an earlier edition's notice was closed", () => {
    expect(isEditionNoticeDue("2027-01-02", WHILE_SHOWN)).toBe(true);
  });

  it("is shown through 2027-02-04 and not after", () => {
    const lastMinute = new Date("2027-02-04T23:59:00+03:00");
    const nextDay = new Date("2027-02-05T00:00:00+03:00");

    expect(isEditionNoticeDue(undefined, lastMinute)).toBe(true);
    expect(isEditionNoticeDue(undefined, nextDay)).toBe(false);
  });
});

describe("buildClosedNoticeCookie", () => {
  it("keeps the edition for a year with SameSite=Lax", () => {
    expect(buildClosedNoticeCookie(false)).toBe(
      `gipiti_edition_notice=${EDITION_NOTICE.id}; path=/; max-age=31536000; samesite=lax`
    );
  });

  it("is Secure when asked to be", () => {
    expect(buildClosedNoticeCookie(true)).toContain("; secure");
  });
});
