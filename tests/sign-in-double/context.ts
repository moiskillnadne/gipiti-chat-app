import type { ServerResponse } from "node:http";

import type { DOUBLE_CREDENTIALS } from "./config";
import type { GrantStore } from "./grants";

export type DoubleCredentials = Record<keyof typeof DOUBLE_CREDENTIALS, string>;

/** What every route of one double shares. */
export type DoubleContext = {
  credentials: DoubleCredentials;
  grants: GrantStore;
  /** The wait of a `slow` answer; it ends early when the caller gives up. */
  delay: (response: ServerResponse) => Promise<void>;
};
