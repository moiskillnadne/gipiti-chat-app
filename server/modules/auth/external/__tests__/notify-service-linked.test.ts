import { beforeEach, describe, expect, it, vi } from "vitest";

import { notifyServiceLinked } from "@/server/modules/auth/external/notify-service-linked";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("@/server/modules/email/send-sign-in-service-linked", () => ({
  sendSignInServiceLinkedEmail: send,
}));

beforeEach(() => vi.clearAllMocks());

describe("notifyServiceLinked", () => {
  it("names the service in our own words", async () => {
    await notifyServiceLinked("ivan@mail.ru", "yandex");

    expect(send).toHaveBeenCalledExactlyOnceWith({
      email: "ivan@mail.ru",
      service: "Яндекс ID",
    });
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
