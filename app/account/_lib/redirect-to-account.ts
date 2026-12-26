import { redirect } from "next/navigation";

import {
  buildAccountAddress,
  type PageSearchParams,
} from "./build-account-address";
import { checkAccountRedesignFlag } from "./check-account-redesign-flag";

/**
 * Sends a visitor of an old account page to its place under `/account`, when
 * the new area is on for them. Each old page calls it right after its sign-in
 * gate. The old addresses must keep redirecting for good: the offer names
 * `/subscription/manage` and stored chat messages name `/subscription`.
 */
export const redirectToAccount = async (
  path: `/account${string}`,
  searchParams: Promise<PageSearchParams>
): Promise<void> => {
  if (await checkAccountRedesignFlag()) {
    redirect(buildAccountAddress(path, await searchParams));
  }
};
