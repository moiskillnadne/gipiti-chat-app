/**
 * `POST /auth/register` with an invitation code, against the real database.
 * The flag of the invite program is the only stand-in.
 */
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { db } from "@/server/db/connection";
import { balance, referral, user } from "@/server/db/schema";
import { isReferralProgramEnabled } from "@/server/flags";
import { canonicalizeEmail } from "@/server/modules/auth/canonical-email";
import { registerUser } from "@/server/modules/auth/register-user";
import { seedReferrer } from "@/server/modules/referrals/__integration__/referral-scenarios";
import {
  closeDatabaseConnection,
  readUsersByEmail,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";

// There is no request scope here: the flags read these two.
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => null, getAll: () => [] }),
}));

const PASSWORD = "Str0ng!Passw0rd";
const OTHER_CURRENCY_CODE = "USD";
const handlers = createHandler(v1Router, { prefix: "/api/v1" });

const uniqueEmail = (): string => `invited-${randomUUID()}@example.test`;

type Answer = { status: number; body: { data?: { reason?: string } } };

const register = async (
  email: string,
  referralCode?: string
): Promise<Answer> => {
  const response = await handlers.POST(
    new Request("http://localhost/api/v1/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password: PASSWORD,
        referralCode,
        client: { platform: "ios" },
      }),
    })
  );

  return { status: response.status, body: await response.json() };
};

const readReferrals = () => db.select().from(referral);

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("sign-up through the API with an invitation code", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    await seedCurrency(OTHER_CURRENCY_CODE);
    vi.spyOn(isReferralProgramEnabled, "run").mockResolvedValue(true);
    vi.spyOn(console, "info").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates the account and one row for the inviter of the code", async () => {
    // Arrange
    const inviter = await seedReferrer();
    await seedReferrer();
    const email = uniqueEmail();

    // Act
    const answer = await register(email, inviter.code);

    // Assert
    expect(answer.status).toBe(201);
    const [friend] = await readUsersByEmail(email);
    expect(await readReferrals()).toEqual([
      expect.objectContaining({
        friendUserId: friend.id,
        referrerUserId: inviter.id,
        blockedReason: null,
      }),
    ]);
    expect(isReferralProgramEnabled.run).toHaveBeenCalledWith({
      identify: { user: { id: inviter.id } },
    });
  });

  it.each<[string, () => Promise<string>]>([
    ["unknown", () => Promise.resolve("ffffffffff")],
    ["malformed", () => Promise.resolve("not a code")],
    ["empty", () => Promise.resolve("")],
    [
      "an unverified inviter's",
      async () => {
        const inviter = await seedReferrer();
        await db
          .update(user)
          .set({ emailVerified: false })
          .where(eq(user.id, inviter.id));

        return inviter.code;
      },
    ],
    [
      "a non-ruble inviter's",
      async () => {
        const inviter = await seedReferrer();
        await db
          .update(balance)
          .set({ currencyCode: OTHER_CURRENCY_CODE })
          .where(eq(balance.userId, inviter.id));

        return inviter.code;
      },
    ],
    [
      "switched off by the program flag",
      async () => {
        const inviter = await seedReferrer();
        vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(false);

        return inviter.code;
      },
    ],
  ])(
    "answers 400 and writes no account for a code that is %s",
    async (_case, arrange) => {
      // Arrange
      const code = await arrange();
      const email = uniqueEmail();

      // Act
      const answer = await register(email, code);

      // Assert
      expect(answer.status).toBe(400);
      expect(answer.body.data?.reason).toBe("referral_code_invalid");
      expect(await readUsersByEmail(email)).toEqual([]);
      expect(await readReferrals()).toEqual([]);
    }
  );

  it("answers a bad code the same for a taken and a free email", async () => {
    // Arrange
    const takenEmail = uniqueEmail();
    await register(takenEmail);

    // Act
    const taken = await register(takenEmail, "ffffffffff");
    const free = await register(uniqueEmail(), "ffffffffff");

    // Assert
    expect(taken.status).toBe(400);
    expect(taken).toEqual(free);
  });

  it("accepts a code typed in upper case with spaces around it", async () => {
    // Arrange
    const inviter = await seedReferrer();

    // Act
    const answer = await register(
      uniqueEmail(),
      ` ${inviter.code.toUpperCase()} `
    );

    // Assert
    expect(answer.status).toBe(201);
    expect(await readReferrals()).toEqual([
      expect.objectContaining({ referrerUserId: inviter.id }),
    ]);
  });

  it("creates the account of the inviter's own mailbox with a blocked row", async () => {
    // Arrange
    const inviter = await seedReferrer();
    const mailbox = `self-${randomUUID()}`;
    await db
      .update(user)
      .set({
        email: `${mailbox}@example.test`,
        emailCanonical: canonicalizeEmail(`${mailbox}@example.test`),
      })
      .where(eq(user.id, inviter.id));
    const email = `${mailbox}+second@example.test`;

    // Act
    const answer = await register(email, inviter.code);

    // Assert
    expect(answer.status).toBe(201);
    const [friend] = await readUsersByEmail(email);
    expect(friend.signupBonusWithheldReason).toBe("same_mailbox");
    expect(await readReferrals()).toEqual([
      expect.objectContaining({
        friendUserId: friend.id,
        blockedReason: "same_mailbox",
      }),
    ]);
  });

  it("creates an account without a code and no row", async () => {
    // Arrange
    const email = uniqueEmail();

    // Act
    const answer = await register(email);

    // Assert
    expect(answer.status).toBe(201);
    expect(await readUsersByEmail(email)).toHaveLength(1);
    expect(await readReferrals()).toEqual([]);
    expect(isReferralProgramEnabled.run).not.toHaveBeenCalled();
  });

  it("never stops the website's sign-up for a code that does not invite", async () => {
    // Arrange
    const email = uniqueEmail();

    // Act
    const result = await registerUser({
      email,
      password: PASSWORD,
      ip: null,
      geo: { country: null, region: null, city: null, language: null },
      referralCode: "ffffffffff",
    });

    // Assert
    expect(result.status).toBe("registered");
    expect(await readUsersByEmail(email)).toHaveLength(1);
    expect(await readReferrals()).toEqual([]);
  });
});
