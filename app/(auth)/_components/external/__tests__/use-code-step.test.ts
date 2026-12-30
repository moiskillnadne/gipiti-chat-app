import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type CodeStepInput,
  useCodeStep,
} from "@/app/(auth)/_components/external/use-code-step";
import {
  resendSignInCode,
  submitExternalSignInCode,
} from "@/app/(auth)/external-sign-in-actions";

import { renderHook } from "./hook-harness";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./hook-harness")).reactHooks,
}));
vi.mock("@/app/(auth)/external-sign-in-actions", () => ({
  resendSignInCode: vi.fn(),
  submitExternalSignInCode: vi.fn(),
}));
vi.mock("@/client/shared/analytics/analytics", () => ({ track: vi.fn() }));

const submitCode = vi.mocked(submitExternalSignInCode);
const resend = vi.mocked(resendSignInCode);

const EVENT = {
  preventDefault: vi.fn(),
} as unknown as FormEvent<HTMLFormElement>;

/** The form and the field, as far as the hook uses them. */
const mount = (overrides: Partial<CodeStepInput> = {}) => {
  const requestSubmit = vi.fn();
  const field = { focus: vi.fn(), select: vi.fn() };
  const { result } = renderHook(() => {
    const step = useCodeStep({
      provider: "vk",
      needsWipeWarning: false,
      codeProblem: null,
      resendInSeconds: 0,
      canResend: true,
      onConfirmNeeded: vi.fn(),
      ...overrides,
    });
    Object.assign(step.formRef, { current: { requestSubmit } });
    Object.assign(step.inputRef, { current: field });

    return step;
  });

  return { result, requestSubmit, field };
};

describe("useCodeStep", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it.each([
    [{ codeProblem: "not_sent" }, "sendFailed"],
    [{ codeProblem: "expired" }, "expired"],
    [{ codeProblem: "too_many_attempts" }, "tooManyAttempts"],
    [{ codeProblem: "expired", canResend: false }, "tooManyLetters"],
    [{ codeProblem: null }, null],
  ] as const)("opens %j saying %s", (input, error) => {
    // Act
    const { result } = mount(input);

    // Assert
    expect(result.current.error).toBe(error);
  });

  it("sends one request for a double press", () => {
    // Arrange
    const { result } = mount();
    submitCode.mockReturnValue(new Promise(vi.fn()));
    result.current.changeCode("123456");

    // Act
    result.current.submit(EVENT);
    result.current.submit(EVENT);

    // Assert
    expect(submitCode).toHaveBeenCalledOnce();
    expect(result.current.busy).toBe("checking");
  });

  it("submits by itself once, and again after a new letter", async () => {
    // Arrange
    const { result, requestSubmit } = mount();
    resend.mockResolvedValue({ status: "sent", resendInSeconds: 60 });

    // Act and assert
    result.current.changeCode("123456");
    result.current.changeCode("12345");
    result.current.changeCode("123457");
    expect(requestSubmit).toHaveBeenCalledOnce();

    result.current.resend(EVENT);
    await vi.advanceTimersByTimeAsync(0);
    expect(result.current.code).toBe("");
    expect(result.current.seconds).toBe(60);
    result.current.changeCode("123456");
    expect(requestSubmit).toHaveBeenCalledTimes(2);
  });

  it("puts the focus back on a wrong code, ready to be replaced", async () => {
    // Arrange
    const { result, field } = mount();
    submitCode.mockResolvedValue({ status: "invalid_code", attemptsLeft: 4 });
    result.current.changeCode("123456");

    // Act
    result.current.submit(EVENT);
    await vi.advanceTimersByTimeAsync(0);

    // Assert
    expect(result.current.error).toBe("wrong");
    expect(result.current.isCodeRejected).toBe(true);
    expect(field.focus).toHaveBeenCalledBefore(field.select);
  });

  it("stays usable after a request that never answered", async () => {
    // Arrange
    const { result } = mount();
    submitCode.mockRejectedValueOnce(new Error("offline"));
    submitCode.mockReturnValue(new Promise(vi.fn()));
    result.current.changeCode("123456");

    // Act
    result.current.submit(EVENT);
    await vi.advanceTimersByTimeAsync(0);
    const { error, busy } = result.current;
    result.current.submit(EVENT);

    // Assert
    expect({ error, busy }).toEqual({ error: "failed", busy: null });
    expect(submitCode).toHaveBeenCalledTimes(2);
  });
});
