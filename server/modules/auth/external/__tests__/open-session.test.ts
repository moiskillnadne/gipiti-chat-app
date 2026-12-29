import { beforeEach, describe, expect, it, vi } from "vitest";

import { openExternalSession } from "@/server/modules/auth/external/open-session";

const { signIn } = vi.hoisted(() => ({ signIn: vi.fn() }));

vi.mock("@/server/modules/auth/next-auth", () => ({ signIn }));

beforeEach(() => vi.clearAllMocks());

describe("openExternalSession", () => {
  it("signs in with the ticket, without a redirect", async () => {
    signIn.mockResolvedValue("https://gipiti.ru/chat");

    expect(await openExternalSession("ticket", "vk")).toBe(true);
    expect(signIn).toHaveBeenCalledExactlyOnceWith("external-identity", {
      ticket: "ticket",
      redirect: false,
    });
  });

  it("answers false when the ticket opened nothing", async () => {
    signIn.mockResolvedValue(
      "https://gipiti.ru/api/auth/error?error=Configuration"
    );

    expect(await openExternalSession("ticket", "vk")).toBe(false);
  });

  it("answers false when signing in throws, logging no ticket", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {
      // Asserted on, not printed.
    });
    signIn.mockRejectedValue(new Error("ticket"));

    expect(await openExternalSession("ticket", "vk")).toBe(false);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('"ticket"');
  });
});
