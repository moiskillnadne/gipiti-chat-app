import {
  LINK_FAILURE_CODES,
  type LinkFailureCode,
} from "@/lib/auth/external-sign-in-paths";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { SERVICE_PROVIDERS } from "./sign-in-methods";

export type ReturnNotice =
  | { kind: "linked"; provider: ExternalProviderId }
  | { kind: "failed"; code: LinkFailureCode; provider: ExternalProviderId };

type SearchParams = Record<string, string | string[] | undefined>;

const toProvider = (
  value: string | string[] | undefined
): ExternalProviderId | undefined =>
  SERVICE_PROVIDERS.find((provider) => provider === value);

/** What `?linked=` or `?failed=…&via=…` says; unknown values say nothing. */
export const parseReturnNotice = ({
  linked,
  failed,
  via,
}: SearchParams): ReturnNotice | null => {
  const linkedProvider = toProvider(linked);
  if (linkedProvider) {
    return { kind: "linked", provider: linkedProvider };
  }

  const code = LINK_FAILURE_CODES.find((known) => known === failed);
  const provider = toProvider(via);

  return code && provider ? { kind: "failed", code, provider } : null;
};
