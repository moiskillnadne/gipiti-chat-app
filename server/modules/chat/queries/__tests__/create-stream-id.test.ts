import { beforeEach, describe, expect, it, vi } from "vitest";

const { valuesMock, insertMock } = vi.hoisted(() => {
  const values = vi.fn().mockResolvedValue(undefined);
  return { valuesMock: values, insertMock: vi.fn(() => ({ values })) };
});

vi.mock("@/server/db/connection", () => ({ db: { insert: insertMock } }));

import { createStreamId } from "../create-stream-id";

describe("createStreamId", () => {
  beforeEach(() => {
    valuesMock.mockClear();
  });

  it("stores the createdAt it is given", async () => {
    const messageCreatedAt = new Date("2026-01-01T12:00:00.000Z");

    await createStreamId({
      streamId: "s1",
      chatId: "c1",
      createdAt: messageCreatedAt,
    });

    expect(valuesMock).toHaveBeenCalledWith({
      id: "s1",
      chatId: "c1",
      createdAt: messageCreatedAt,
    });
  });

  it("defaults to the current time", async () => {
    const before = Date.now();

    await createStreamId({ streamId: "s1", chatId: "c1" });

    const [{ createdAt }] = valuesMock.mock.calls[0];
    expect(createdAt.getTime()).toBeGreaterThanOrEqual(before);
  });
});
