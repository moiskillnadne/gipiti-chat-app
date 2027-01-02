import { beforeEach, describe, expect, it, vi } from "vitest";

import { readLifecycleEmailsFlag } from "@/server/http/read-lifecycle-emails-flag";
import { loadEmailPreferences } from "@/server/modules/email-preferences/load-email-preferences";
import { findLettersAccount } from "@/server/modules/email-preferences/queries/account";
import { findLatestConsent } from "@/server/modules/email-preferences/queries/consents";
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";

vi.mock("@/server/http/read-lifecycle-emails-flag", () => ({
  readLifecycleEmailsFlag: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/queries/account", () => ({
  findLettersAccount: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/queries/consents", () => ({
  findLatestConsent: vi.fn(),
}));
vi.mock("@/server/modules/email-preferences/queries/email-state", () => ({
  findEmailState: vi.fn(),
}));

describe("loadEmailPreferences with the flag off", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(readLifecycleEmailsFlag).mockResolvedValue(false);
  });

  it("offers nothing and runs no query", async () => {
    const preferences = await loadEmailPreferences("user-1");

    expect(preferences).toEqual({
      isAvailable: false,
      isSubscribed: false,
      isEmailVerified: false,
      shouldOfferInChat: false,
      email: null,
    });
    expect(findLettersAccount).not.toHaveBeenCalled();
    expect(findLatestConsent).not.toHaveBeenCalled();
    expect(findEmailState).not.toHaveBeenCalled();
  });
});
