import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  TOPUP_MAX_MAJOR_UNITS,
  TOPUP_MIN_MAJOR_UNITS,
  TOPUP_TESTER_MIN_MAJOR_UNITS,
} from "@/lib/billing/constants";
import type { Me } from "@/server/api/v1/_schemas/me";
import { loadMe } from "@/server/api/v1/me/load-me";
import { seedUserInCurrency } from "@/server/modules/billing/__integration__/seed-billing-data";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";

const MINOR_UNITS_PER_MAJOR = 100;

/** `loadMe` for a seeded user, who must exist. */
const loadSeededMe = async (userId: string): Promise<Me> => {
  const me = await loadMe(userId);
  if (!me) {
    throw new Error("seeded user is missing");
  }

  return me;
};

describe("the top-up bounds of GET /me against a real database", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    await seedCurrency("USD");
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("offers a RUB user what the plan card enforces: the public minimum and maximum", async () => {
    // Arrange
    const userId = await seedUserInCurrency({ currencyCode: "RUB" });

    // Act
    const me = await loadSeededMe(userId);

    // Assert
    expect(me.features.topup).toBe(true);
    expect(me.topup).toEqual({
      min: {
        amountMinor: TOPUP_MIN_MAJOR_UNITS * MINOR_UNITS_PER_MAJOR,
        currencyCode: "RUB",
      },
      max: {
        amountMinor: TOPUP_MAX_MAJOR_UNITS * MINOR_UNITS_PER_MAJOR,
        currencyCode: "RUB",
      },
    });
  });

  it("offers a tester the lowered minimum, read fresh from the database", async () => {
    // Arrange
    const userId = await seedUserInCurrency({
      currencyCode: "RUB",
      isTester: true,
    });

    // Act
    const me = await loadSeededMe(userId);

    // Assert
    expect(me.topup?.min.amountMinor).toBe(
      TOPUP_TESTER_MIN_MAJOR_UNITS * MINOR_UNITS_PER_MAJOR
    );
    expect(me.topup?.max.amountMinor).toBe(
      TOPUP_MAX_MAJOR_UNITS * MINOR_UNITS_PER_MAJOR
    );
  });

  it("offers a user whose balance is in another currency no top-up, as the create-intent route refuses it", async () => {
    // Arrange
    const userId = await seedUserInCurrency({ currencyCode: "USD" });

    // Act
    const me = await loadSeededMe(userId);

    // Assert
    expect(me.balance?.total.currencyCode).toBe("USD");
    expect(me.topup).toBeNull();
    expect(me.features.topup).toBe(false);
  });
});
