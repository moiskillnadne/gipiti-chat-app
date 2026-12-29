/**
 * The main metric of the public site test, run from its document
 * (`docs/experiments/landing-v2.md`) on rows that meet each of its rules.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { analyticsEvent, user } from "@/server/db/schema";
import { createUser } from "@/server/modules/users/queries/create-user";
import { seedCurrency } from "@/tests/integration/helpers";

const DOCUMENT = resolve(
  __dirname,
  "../../../../docs/experiments/landing-v2.md"
);
const QUERY_BLOCK = /```sql\n(-- site_v2 main metric[\s\S]*?)\n```/;
const T0 = "2026-01-10 00:00:00";
const END = "2026-02-10 00:00:00";

type Exposure = {
  variant: "old" | "new";
  day: string;
  isForced?: boolean;
  isFallback?: boolean;
  path?: string;
};

type AccountSeed = {
  day: string;
  anonymousId?: string;
  isTester?: boolean;
  withheldReason?: "device";
};

const toDate = (day: string): Date => new Date(`${day}T12:00:00.000Z`);

const seedVisitor = async (...exposures: Exposure[]): Promise<string> => {
  const anonymousId = randomUUID();
  await db.insert(analyticsEvent).values(
    exposures.map(
      ({ variant, day, isForced = false, isFallback = false, path = "/" }) => ({
        id: randomUUID(),
        name: "experiment_viewed",
        anonymousId,
        path,
        props: { experiment: "site_v2", variant, isForced, isFallback },
        context: {},
        createdAt: toDate(day),
      })
    )
  );

  return anonymousId;
};

const seedAccount = async ({
  day,
  anonymousId,
  isTester = false,
  withheldReason,
}: AccountSeed): Promise<string> => {
  const account = await createUser(
    `${randomUUID()}@example.test`,
    "Str0ng!Passw0rd",
    undefined,
    undefined,
    { ipKey: null, deviceId: null, ...(anonymousId && { anonymousId }) }
  );
  await db
    .update(user)
    .set({
      createdAt: toDate(day),
      isTester,
      signupBonusWithheldReason: withheldReason ?? null,
    })
    .where(eq(user.id, account.id));

  return account.id;
};

const runQuery = async (): Promise<Record<string, unknown>[]> => {
  const query = QUERY_BLOCK.exec(readFileSync(DOCUMENT, "utf8"))?.[1];
  if (!query) {
    throw new Error("The document has no query block");
  }

  return [...(await db.$client.unsafe(query, [T0, END]))];
};

const old = (day: string): Exposure => ({ variant: "old", day });
const fresh = (day: string): Exposure => ({ variant: "new", day });

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "AnalyticsEvent"`);
  await db.execute(sql`TRUNCATE TABLE ${user} CASCADE`);
  // A new account gets a balance, which needs its currency.
  await seedCurrency();
});

describe("the main metric of the public site test", () => {
  it("counts who the rules say, in each half", async () => {
    // Arrange: plain visitors, one of each half converting.
    const oldConverted = await seedVisitor(old("2026-01-12"));
    await seedAccount({ day: "2026-01-13", anonymousId: oldConverted });
    await seedVisitor(old("2026-01-12"));
    const newConverted = await seedVisitor(fresh("2026-01-12"));
    await seedAccount({ day: "2026-01-18", anonymousId: newConverted });

    // A page the split did not choose is no variant seen.
    await seedVisitor(
      { ...old("2026-01-12"), isFallback: true },
      fresh("2026-01-13")
    );
    // Signed up, but bonuses withheld: stays, not converted.
    const withheld = await seedVisitor(fresh("2026-01-12"));
    await seedAccount({
      day: "2026-01-13",
      anonymousId: withheld,
      withheldReason: "device",
    });
    // Signed up too late: stays, not converted.
    const late = await seedVisitor(fresh("2026-01-12"));
    await seedAccount({ day: "2026-01-25", anonymousId: late });

    // Excluded altogether: seen before T0, only previewed, only a fallback.
    await seedVisitor(old("2026-01-05"), fresh("2026-01-12"));
    await seedVisitor({ ...fresh("2026-01-12"), isForced: true });
    await seedVisitor({ ...old("2026-01-12"), isFallback: true });
    // Excluded: saw both (once through a preview).
    await seedVisitor(old("2026-01-12"), fresh("2026-01-14"));
    await seedVisitor(fresh("2026-01-12"), {
      ...old("2026-01-14"),
      isForced: true,
    });
    // Excluded: a tester, and a first exposure less than 7 days before the end.
    const tester = await seedVisitor(fresh("2026-01-12"));
    await seedAccount({
      day: "2026-01-13",
      anonymousId: tester,
      isTester: true,
    });
    await seedVisitor(old("2026-02-08"));

    // Already had an account: signed in after the page, or made it earlier.
    const signedIn = await seedVisitor(fresh("2026-01-12"));
    const oldAccount = await seedAccount({ day: "2025-12-01" });
    await db.insert(analyticsEvent).values({
      id: randomUUID(),
      name: "login_completed",
      anonymousId: signedIn,
      userId: oldAccount,
      props: {},
      context: {},
      createdAt: toDate("2026-01-12"),
    });
    const returning = await seedVisitor(old("2026-01-20"));
    await seedAccount({ day: "2025-12-01", anonymousId: returning });

    // Act
    const rows = await runQuery();

    // Assert
    const exposed = { old_exposed: 5, new_exposed: 7 };
    const byEntry = rows.filter((row) =>
      String(row.analysis).startsWith("entry_")
    );
    expect(byEntry).toEqual([
      expect.objectContaining({
        analysis: "entry_home",
        old_visitors: 2,
        new_visitors: 4,
      }),
    ]);
    const overall = rows.filter((row) => !byEntry.includes(row));
    expect(overall).toEqual([
      expect.objectContaining({
        analysis: "main",
        old_visitors: 2,
        old_converted: 1,
        new_visitors: 4,
        new_converted: 1,
        ratio: 0.5,
        ...exposed,
      }),
      expect.objectContaining({
        analysis: "with_existing_accounts",
        old_visitors: 3,
        old_converted: 1,
        new_visitors: 5,
        new_converted: 1,
        ...exposed,
      }),
    ]);
    const [main] = overall;
    expect(main?.ratio_low).toBeLessThan(0.5);
    expect(main?.ratio_high).toBeGreaterThan(0.5);
    expect(main?.sample_ratio_z).toBeCloseTo(2 / Math.sqrt(12));
  });

  it("splits the result by the page a visitor was first seen on", async () => {
    // Arrange: the entry is the first counted page, not a later one.
    await seedVisitor(
      { ...fresh("2026-01-12"), path: "/blog/some-post" },
      { ...fresh("2026-01-14"), path: "/" }
    );
    await seedVisitor({ ...old("2026-01-12"), path: "/models/gpt-6" });
    await seedVisitor({ ...old("2026-01-12"), path: "/register" });
    await seedVisitor({ ...fresh("2026-01-12"), path: "/legal/offer" });

    // Act
    const rows = await runQuery();

    // Assert
    expect(
      rows.map((row) => [row.analysis, row.old_visitors, row.new_visitors])
    ).toEqual([
      ["entry_auth", 1, 0],
      ["entry_blog", 0, 1],
      ["entry_legal", 0, 1],
      ["entry_models", 1, 0],
      ["main", 2, 2],
      ["with_existing_accounts", 2, 2],
    ]);
  });
});
