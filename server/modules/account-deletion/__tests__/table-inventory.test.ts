import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
// biome-ignore lint/performance/noNamespaceImport: every table has to be listed
import * as schema from "@/server/db/schema";
import { TABLE_FATES } from "@/server/modules/account-deletion/table-inventory";

const tables = Object.values(schema as Record<string, unknown>).filter(
  (value): value is PgTable => is(value, PgTable)
);

describe("what a deleted account leaves in each table", () => {
  it("is decided for every table of the schema", () => {
    const names = tables.map((table) => getTableConfig(table).name);

    expect(Object.keys(TABLE_FATES).sort()).toEqual(names.sort());
  });

  it("never calls a table with a reference to the account not personal", () => {
    const referencing = tables
      .filter((table) =>
        getTableConfig(table).foreignKeys.some(
          (key) => getTableConfig(key.reference().foreignTable).name === "User"
        )
      )
      .map((table) => getTableConfig(table).name);

    expect(referencing.length).toBeGreaterThan(10);
    expect(
      referencing.filter((name) => TABLE_FATES[name].fate === "not_personal")
    ).toEqual([]);
  });
});
