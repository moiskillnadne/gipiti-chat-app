/**
 * What the browser needs of the v1 contract to make a request: the method, the
 * path and the input and output structure of each procedure. No schema, so no
 * zod reaches the bundle through it.
 */
import {
  type AnyContractRouter,
  isContractProcedure,
  minifyContractRouter,
} from "@orpc/contract";

import { V1_PREFIX, v1Contract } from "@/server/api/v1/contract";

export const CLIENT_CONTRACT_PATH = "client/shared/api/contract.generated.json";

const keepRouting = (router: AnyContractRouter): unknown => {
  if (isContractProcedure(router)) {
    const { method, path, inputStructure, outputStructure } =
      router["~orpc"].route;
    // `errorMap` and `meta` are what oRPC recognises a procedure by.
    return {
      "~orpc": {
        errorMap: {},
        meta: {},
        route: { method, path, inputStructure, outputStructure },
      },
    };
  }

  return Object.fromEntries(
    Object.entries(router).map(([key, child]) => [key, keepRouting(child)])
  );
};

export const serializeClientContract = (): string =>
  `${JSON.stringify(
    {
      prefix: V1_PREFIX,
      router: keepRouting(minifyContractRouter(v1Contract)),
    },
    null,
    2
  )}\n`;
