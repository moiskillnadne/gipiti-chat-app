/**
 * Fails when `client/shared/api/contract.generated.json` does not match the v1
 * contract. `pnpm build` (the deploy) and `pnpm check` both run it: two
 * changes of the contract can merge without a conflict and leave the file, and
 * so a screen, without an endpoint. It needs no database and no environment.
 */
import { readFileSync } from "node:fs";

import {
  CLIENT_CONTRACT_PATH,
  serializeClientContract,
} from "./lib/build-client-contract";

if (readFileSync(CLIENT_CONTRACT_PATH, "utf8") !== serializeClientContract()) {
  console.error(
    `${CLIENT_CONTRACT_PATH} is out of date: run \`pnpm api:spec\` and commit it.`
  );
  process.exit(1);
}
