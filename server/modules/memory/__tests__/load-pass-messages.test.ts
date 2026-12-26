import { describe, expect, it, vi } from "vitest";

import { cutToLimit } from "@/server/modules/memory/queries/load-pass-messages";

vi.mock("@/server/db/connection", () => ({ db: {} }));

const rowsAt = (seconds: number[]) =>
  seconds.map((second, index) => ({
    id: `message-${index}`,
    role: "user",
    parts: [],
    createdAt: new Date(second * 1000),
  }));

const upTo = (count: number) => Array.from({ length: count }, (_, i) => i);

describe("cutToLimit", () => {
  it("keeps everything within the limit", () => {
    const rows = rowsAt(upTo(200));

    expect(cutToLimit(rows)).toEqual({ messages: rows, hasMoreRows: false });
  });

  it("cuts to the limit and says more is waiting", () => {
    const { messages, hasMoreRows } = cutToLimit(rowsAt(upTo(201)));

    expect(messages).toHaveLength(200);
    expect(hasMoreRows).toBe(true);
  });

  it("does not split messages of one moment", () => {
    // The last kept row and the first dropped one share their time.
    const rows = rowsAt([...upTo(199), 199, 199]);

    expect(cutToLimit(rows).messages).toHaveLength(199);
  });

  it("keeps a full page when every row has one time", () => {
    const rows = rowsAt(upTo(201).map(() => 1));

    expect(cutToLimit(rows).messages).toHaveLength(200);
  });
});
