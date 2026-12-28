import { describe, expect, it } from "vitest";

import { readAccessAfterDisconnect } from "@/server/modules/integrations/access-after-disconnect";

describe("readAccessAfterDisconnect", () => {
  it.each([
    ["mpstats", "kept"],
    ["yandex_disk", "kept"],
    ["kaiten", "kept"],
    ["bitrix24", "kept"],
    ["linear", "ended"],
    ["yougile", "ended"],
    ["planfix", "ended"],
    ["gmail", "ended"],
    ["google_calendar", "ended"],
  ] as const)("says of %s alone: %s", (id, access) => {
    expect(readAccessAfterDisconnect(id, [id])).toBe(access);
  });

  it.each(["gmail", "google_calendar"] as const)(
    "keeps the access of %s while the other Google service is connected",
    (id) => {
      expect(readAccessAfterDisconnect(id, ["gmail", "google_calendar"])).toBe(
        "kept_until_other_disconnected"
      );
    }
  );

  it("is not changed by services of other vendors", () => {
    expect(readAccessAfterDisconnect("gmail", ["gmail", "linear"])).toBe(
      "ended"
    );
  });
});
