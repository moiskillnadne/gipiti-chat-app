import { readFileSync } from "node:fs";

import { isContractProcedure } from "@orpc/contract";
import { describe, expect, it } from "vitest";

import { v1Routes } from "@/client/shared/api/contract";
import {
  CLIENT_CONTRACT_PATH,
  serializeClientContract,
} from "@/scripts/lib/build-client-contract";
import { v1Contract } from "@/server/api/v1/contract";

type Node = Record<string, unknown>;

const listProcedures = (
  router: unknown,
  path: string[] = []
): [string, Node][] =>
  isContractProcedure(router)
    ? [[path.join("."), router["~orpc"].route as Node]]
    : Object.entries(router as Node).flatMap(([key, child]) =>
        listProcedures(child, [...path, key])
      );

describe("the contract the browser ships", () => {
  it("is up to date; run `pnpm api:spec` after changing a contract", () => {
    expect(readFileSync(CLIENT_CONTRACT_PATH, "utf8")).toBe(
      serializeClientContract()
    );
  });

  it("routes every procedure of the contract as the contract does", () => {
    // Arrange
    const expected = listProcedures(v1Contract).map(([name, route]) => [
      name,
      route.method,
      route.path,
      route.inputStructure,
      route.outputStructure,
    ]);

    // Act
    const shipped = listProcedures(v1Routes).map(([name, route]) => [
      name,
      route.method,
      route.path,
      route.inputStructure,
      route.outputStructure,
    ]);

    // Assert
    expect(shipped.length).toBeGreaterThan(0);
    expect(shipped).toEqual(expected);
  });
});
