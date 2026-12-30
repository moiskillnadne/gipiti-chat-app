import type { FormEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useEmailStep } from "@/app/(auth)/_components/external/use-email-step";
import { submitSignInEmail } from "@/app/(auth)/external-sign-in-actions";

import { renderHook } from "./hook-harness";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./hook-harness")).reactHooks,
}));
vi.mock("@/app/(auth)/external-sign-in-actions", () => ({
  submitSignInEmail: vi.fn(),
}));
vi.mock("@/client/shared/analytics/analytics", () => ({ track: vi.fn() }));

const sendTo = vi.mocked(submitSignInEmail);

const EVENT = {
  preventDefault: vi.fn(),
} as unknown as FormEvent<HTMLFormElement>;

describe("useEmailStep, back from the code to the address", () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it("starts with the earlier address and sends the corrected one once", async () => {
    // Arrange
    const onSent = vi.fn();
    sendTo.mockResolvedValue({ status: "sent", resendInSeconds: 60 });
    const { result } = renderHook(() =>
      useEmailStep({
        provider: "vk",
        initialEmail: "ivan@mial.ru",
        onSent,
      })
    );
    expect(result.current.email).toBe("ivan@mial.ru");

    // Act
    result.current.changeEmail("ivan@mail.ru");
    result.current.submit(EVENT);
    result.current.submit(EVENT);

    // Assert
    await vi.waitFor(() =>
      expect(onSent).toHaveBeenCalledWith("ivan@mail.ru", 60)
    );
    expect(sendTo).toHaveBeenCalledExactlyOnceWith({ email: "ivan@mail.ru" });
  });
});
