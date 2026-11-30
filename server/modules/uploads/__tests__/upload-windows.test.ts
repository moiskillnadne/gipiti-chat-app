import { describe, expect, it } from "vitest";

import {
  STALE_PENDING_UPLOAD_AGE_MS,
  STALE_REJECTED_UPLOAD_AGE_MS,
  UPLOAD_COMPLETION_WINDOW_MS,
  UPLOAD_TOKEN_LIFETIME_MS,
} from "../upload-windows";

const MINUTE_MS = 60 * 1000;

describe("the upload time windows", () => {
  it("keeps the order token < completion window < cron deletion of a pending upload", () => {
    // Assert: a `complete` in flight (at most 45 s) can never overlap the
    // cron's deletion of the same row.
    expect(UPLOAD_TOKEN_LIFETIME_MS).toBe(15 * MINUTE_MS);
    expect(UPLOAD_COMPLETION_WINDOW_MS).toBe(45 * MINUTE_MS);
    expect(STALE_PENDING_UPLOAD_AGE_MS).toBe(60 * MINUTE_MS);
    expect(UPLOAD_TOKEN_LIFETIME_MS).toBeLessThan(UPLOAD_COMPLETION_WINDOW_MS);
    expect(UPLOAD_COMPLETION_WINDOW_MS + 45_000).toBeLessThan(
      STALE_PENDING_UPLOAD_AGE_MS
    );
  });

  it("keeps a rejected upload for a day", () => {
    // Assert
    expect(STALE_REJECTED_UPLOAD_AGE_MS).toBe(24 * 60 * MINUTE_MS);
  });
});
