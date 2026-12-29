import { describe, expect, it } from "vitest";

import { toStepView } from "@/app/(auth)/_components/external/step-view";

describe("toStepView", () => {
  it("shows nothing when there is nothing to finish", () => {
    expect(toStepView({ status: "none" })).toBeNull();
  });

  it("asks for the address when the service gave none", () => {
    expect(toStepView({ status: "email", provider: "vk" })).toEqual({
      kind: "email",
      provider: "vk",
      email: "",
    });
  });

  it("keeps the facts of the code step", () => {
    // Arrange
    const step = {
      status: "code",
      provider: "yandex",
      email: "i••••v@mail.ru",
      isEmailFromService: true,
      needsWipeWarning: true,
      hasLiveCode: true,
      codeProblem: null,
      resendInSeconds: 42,
      canResend: true,
    } as const;
    const { status, ...facts } = step;

    // Act
    const view = toStepView(step);

    // Assert
    expect(view).toEqual({ kind: status, ...facts });
  });
});
