import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  describePasswordChangeFailure,
  validatePasswordFields,
} from "@/app/account/security/_lib/password-change";
import { createTranslator } from "@/lib/i18n/format";
import errors from "@/messages/ru.errors.json" with { type: "json" };
import ru from "@/messages/ru.json" with { type: "json" };

const t = createTranslator({ ...ru, errors } as Record<string, unknown>);

const VALID = {
  currentPassword: "OldPassword123!",
  newPassword: "NewPassword123!",
  repeatPassword: "NewPassword123!",
};

const apiError = (code: string, reason?: string): ORPCError<string, unknown> =>
  new ORPCError(code, { data: reason ? { reason } : undefined });

describe("validatePasswordFields", () => {
  it("accepts a full form", () => {
    // Act and assert
    expect(validatePasswordFields(VALID)).toEqual({});
  });

  it("names every empty field", () => {
    // Act
    const errorsByField = validatePasswordFields({
      currentPassword: "",
      newPassword: "",
      repeatPassword: "",
    });

    // Assert
    expect(Object.keys(errorsByField)).toEqual([
      "currentPassword",
      "newPassword",
      "repeatPassword",
    ]);
  });

  it("gives the first unmet rule for a weak password", () => {
    // Act
    const { newPassword } = validatePasswordFields({
      ...VALID,
      newPassword: "password",
      repeatPassword: "password",
    });

    // Assert
    expect(newPassword).toBe("auth.validation.uppercase");
  });

  it("refuses a repeat that differs", () => {
    // Act
    const result = validatePasswordFields({ ...VALID, repeatPassword: "x" });

    // Assert
    expect(result).toEqual({
      repeatPassword: "auth.validation.passwordMismatch",
    });
  });
});

describe("describePasswordChangeFailure", () => {
  it("puts a wrong current password at its field, not a lost session", () => {
    // Act
    const failure = describePasswordChangeFailure(
      apiError("UNAUTHORIZED", "invalid_credentials")
    );

    // Assert
    expect(failure).toMatchObject({
      kind: "field",
      field: "currentPassword",
    });
  });

  it.each([undefined, "session_revoked", "not_authenticated"])(
    "treats a 401 with reason %s as a lost session",
    (reason) => {
      // Act
      const failure = describePasswordChangeFailure(
        apiError("UNAUTHORIZED", reason)
      );

      // Assert
      expect(failure).toEqual({ kind: "session_lost" });
    }
  );

  it("puts a password the server finds weak at the new password", () => {
    // Act
    const failure = describePasswordChangeFailure(
      apiError("BAD_REQUEST", "weak_password")
    );

    // Assert
    expect(failure).toMatchObject({ kind: "field", field: "newPassword" });
  });

  it.each([
    ["TOO_MANY_REQUESTS", apiError("TOO_MANY_REQUESTS")],
    ["SERVICE_UNAVAILABLE", apiError("SERVICE_UNAVAILABLE")],
    ["network", new TypeError("Failed to fetch")],
  ])("says %s at the form", (_name, error) => {
    // Act
    const failure = describePasswordChangeFailure(error);

    // Assert: the key exists in the dictionary.
    expect(failure.kind).toBe("form");
    const key = failure.kind === "form" ? failure.messageKey : null;
    expect(key && t(key)).not.toBe(key);
  });
});
