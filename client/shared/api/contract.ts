/**
 * The one file in `client/` that may import `server/` (rule
 * `CLIENT_CONTRACT_BRIDGE` in `tests/architecture/rules.ts`), and only for its
 * types. The contract's schemas stay on the server: the browser gets the
 * method and path of each procedure from `contract.generated.json`, written by
 * `pnpm api:spec`.
 */
import type { v1Contract } from "@/server/api/v1/contract";
import generated from "./contract.generated.json" with { type: "json" };

export type { v1Contract } from "@/server/api/v1/contract";

export const V1_PREFIX: string = generated.prefix;

/**
 * The contract without its schemas. Typed as the whole contract so the client
 * keeps its types; only what the link reads is there at run time.
 */
export const v1Routes = generated.router as unknown as typeof v1Contract;
