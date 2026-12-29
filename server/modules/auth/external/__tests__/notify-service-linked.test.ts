import { beforeEach, describe, expect, it, vi } from "vitest";

import { notifyServiceLinked } from "@/server/modules/auth/external/notify-service-linked";

const { send, checkLimit } = vi.hoisted(() => ({
  send: vi.fn(),
  checkLimit: vi.fn(),
}));

vi.mock("@/server/http/rate-limit", () => ({
  checkServiceLinkedNoticeRateLimit: checkLimit,
}));

vi.mock("@/server/modules/email/send-sign-in-service-linked", () => ({
  sendSignInServiceLinkedEmail: send,
}));

beforeEach(() => {
  vi.clearAllMocks();
  checkLimit.mockResolvedValue({ success: true });
});

describe("notifyServiceLinked", () => {
  it("names the service in our own words", async () => {
    await notifyServiceLinked("ivan@mail.ru", "yandex");

    expect(send).toHaveBeenCalledExactlyOnceWith({
      email: "ivan@mail.ru",
      service: "Яндекс ID",
    });
  });

  it.each([
    ["the mailbox has had its letters", { success: false }],
    ["the limiter cannot be asked", { success: false, isUnavailable: true }],
  ])("sends nothing when %s", async (_case, limit) => {
    checkLimit.mockResolvedValue(limit);

    await notifyServiceLinked("ivan@mail.ru", "vk");

    expect(checkLimit).toHaveBeenCalledExactlyOnceWith("ivan@mail.ru");
    expect(send).not.toHaveBeenCalled();
  });

  it("swallows a failure and logs no address", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    send.mockRejectedValue(new Error("ivan@mail.ru"));

    await expect(
      notifyServiceLinked("ivan@mail.ru", "vk")
    ).resolves.toBeUndefined();
    expect(JSON.stringify(logged.mock.calls)).not.toContain("ivan@");
  });
});
