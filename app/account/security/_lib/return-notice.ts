import {
  LINK_FAILURE_CODES,
  type LinkFailureCode,
} from "@/lib/auth/external-sign-in-paths";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { type MethodsView, SERVICE_PROVIDERS } from "./sign-in-methods";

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

/**
 * Whether the account's state agrees with the notice: anybody can write the
 * address. `view` is null while the methods are not read.
 */
export const isNoticeConsistent = (
  notice: ReturnNotice,
  view: MethodsView | null
): boolean => {
  // Says nothing about the account.
  if (notice.kind === "failed" && notice.code === "unavailable") {
    return true;
  }
  const row = view?.services.find(
    (service) => service.provider === notice.provider
  );
  // A browser that repeats a return which succeeded is told `expired`.
  if (notice.kind === "failed" && notice.code === "expired") {
    return !row?.isConnected;
  }
  if (!row) {
    return false;
  }
  const needsConnection =
    notice.kind === "linked" || notice.code === "already_connected";

  return needsConnection ? row.isConnected : true;
};
