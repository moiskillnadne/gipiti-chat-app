import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveInviteRedirect } from "@/app/i/[code]/_lib/resolve-invite-redirect";
import { isReferralProgramEnabled } from "@/server/flags";
import { auth } from "@/server/modules/auth/next-auth";
import { findEligibleReferrer } from "@/server/modules/referrals/queries/find-eligible-referrer";

vi.mock("@/server/flags", () => ({
  isReferralProgramEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/auth/next-auth", () => ({ auth: vi.fn() }));
vi.mock("@/server/modules/referrals/queries/find-eligible-referrer", () => ({
  findEligibleReferrer: vi.fn(),
}));

const CODE = "0123456789";
const mockedAuth = vi.mocked(auth as () => Promise<unknown>);

beforeEach(() => {
  vi.clearAllMocks();
  mockedAuth.mockResolvedValue(null);
  vi.mocked(findEligibleReferrer).mockResolvedValue({
    id: "referrer-1",
    deviceId: null,
  });
  vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(true);
});

describe("resolveInviteRedirect", () => {
  it("shows the invitation when the inviter may invite and has the flag", async () => {
    // Act
    const destination = await resolveInviteRedirect(CODE);

    // Assert
    expect(destination).toBeNull();
    expect(isReferralProgramEnabled.run).toHaveBeenCalledWith({
      identify: { user: { id: "referrer-1" } },
    });
  });

  it("sends a malformed code home without asking anything", async () => {
    // Act
    const destination = await resolveInviteRedirect("nope");

    // Assert
    expect(destination).toBe("/");
    expect(auth).not.toHaveBeenCalled();
    expect(findEligibleReferrer).not.toHaveBeenCalled();
  });

  it("sends a signed-in visitor to the chat", async () => {
    // Arrange
    mockedAuth.mockResolvedValue({ user: { id: "visitor" } });

    // Act
    const destination = await resolveInviteRedirect(CODE);

    // Assert
    expect(destination).toBe("/chat");
    expect(findEligibleReferrer).not.toHaveBeenCalled();
  });

  it("sends an unknown code home", async () => {
    // Arrange
    vi.mocked(findEligibleReferrer).mockResolvedValue(null);

    // Act / Assert
    expect(await resolveInviteRedirect(CODE)).toBe("/");
  });

  it("sends home when the inviter's flag is off", async () => {
    // Arrange
    vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(false);

    // Act / Assert
    expect(await resolveInviteRedirect(CODE)).toBe("/");
  });

  it("logs a failed lookup without its query values and sends home", async () => {
    // Arrange
    const logged = vi.spyOn(console, "error").mockImplementation(() => {
      // Kept out of the test output.
    });
    vi.mocked(findEligibleReferrer).mockRejectedValue(
      new Error(`Failed query: select ... params: ${CODE}`, {
        cause: Object.assign(new Error("boom"), { code: "57014" }),
      })
    );

    // Act / Assert
    expect(await resolveInviteRedirect(CODE)).toBe("/");
    expect(logged).toHaveBeenCalledWith(
      "[referral] Could not open an invite link",
      { errorName: "Error", sqlState: "57014" }
    );
    logged.mockRestore();
  });
});
