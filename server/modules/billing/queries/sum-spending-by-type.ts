import { sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { transaction } from "@/server/db/schema";
import {
  debitType,
  type MonthDebitsFilter,
  monthDebitsCondition,
  type SpendingType,
  spentMinor,
} from "@/server/modules/billing/queries/spending-debits";

export type SpendingByTypeRow = { type: SpendingType; amountMinor: number };

/** Exported before it runs so a test can ask the planner about it. */
export const buildSpendingByTypeQuery = (
  filter: MonthDebitsFilter,
  executor: DatabaseExecutor = db
) =>
  executor
    .select({ type: debitType, amountMinor: spentMinor })
    .from(transaction)
    .where(monthDebitsCondition(filter))
    // By position: the expression holds parameters, which would not match.
    .groupBy(sql`1`);

export const sumSpendingByType = (
  filter: MonthDebitsFilter,
  executor: DatabaseExecutor = db
): Promise<SpendingByTypeRow[]> => buildSpendingByTypeQuery(filter, executor);
