import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { isProductionDeployment: true },
  submit: vi.fn(),
}));

vi.mock("@/server/env", () => mocks.env);
vi.mock("@/server/integrations/indexnow/client", () => ({
  INDEXNOW_KEY_PENDING_STATUS: 202,
  submitToIndexNow: mocks.submit,
}));

import {
  selectRecentlyModifiedUrls,
  submitRecentPages,
} from "@/server/modules/indexnow/submit-recent-pages";

const NOW = new Date("2026-12-31T07:00:00Z");

describe("selectRecentlyModifiedUrls", () => {
  it("takes the pages changed within 3 days, as text or as a date", () => {
    const urls = selectRecentlyModifiedUrls(
      [
        { url: "today", lastModified: new Date("2026-12-31") },
        { url: "last-day", lastModified: "2026-12-28" },
        { url: "too-old", lastModified: "2026-12-27" },
      ],
      NOW
    );

    expect(urls).toEqual(["today", "last-day"]);
  });

  it("counts calendar days, so the hour of the run does not matter", () => {
    const pages = [{ url: "page", lastModified: "2026-12-28" }];

    expect(
      selectRecentlyModifiedUrls(pages, new Date("2026-12-31T23:59:59Z"))
    ).toEqual(["page"]);
    expect(
      selectRecentlyModifiedUrls(pages, new Date("2027-01-01T00:00:00Z"))
    ).toEqual([]);
  });

  it("skips a page without a date and one dated ahead", () => {
    const urls = selectRecentlyModifiedUrls(
      [{ url: "undated" }, { url: "ahead", lastModified: "2027-01-01" }],
      NOW
    );

    expect(urls).toEqual([]);
  });
});

describe("submitRecentPages", () => {
  beforeEach(() => {
    mocks.env.isProductionDeployment = true;
    mocks.submit.mockReset().mockResolvedValue(200);
    vi.spyOn(console, "log").mockReturnValue(undefined);
  });

  it("submits the changed pages", async () => {
    const run = await submitRecentPages(
      [{ url: "fresh", lastModified: "2026-12-30" }, { url: "undated" }],
      NOW
    );

    expect(mocks.submit).toHaveBeenCalledWith(["fresh"]);
    expect(run).toEqual({ outcome: "submitted", submittedCount: 1 });
  });

  it("tells apart an answer that leaves the key unchecked, and logs it", async () => {
    mocks.submit.mockResolvedValue(202);

    const run = await submitRecentPages(
      [{ url: "fresh", lastModified: "2026-12-30" }],
      NOW
    );

    expect(run).toEqual({ outcome: "key_pending", submittedCount: 1 });
    expect(console.log).toHaveBeenCalledWith("[indexnow] accepted", {
      status: 202,
      submittedCount: 1,
    });
  });

  it("makes no request when nothing changed", async () => {
    const run = await submitRecentPages([{ url: "undated" }], NOW);

    expect(mocks.submit).not.toHaveBeenCalled();
    expect(run.outcome).toBe("nothing_new");
  });

  it("submits nothing outside production", async () => {
    mocks.env.isProductionDeployment = false;

    const run = await submitRecentPages(
      [{ url: "fresh", lastModified: "2026-12-30" }],
      NOW
    );

    expect(mocks.submit).not.toHaveBeenCalled();
    expect(run.outcome).toBe("not_production");
  });
});
