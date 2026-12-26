import type { ReactNode } from "react";
import { checkAccountRedesignFlag } from "@/app/account/_lib/check-account-redesign-flag";

// Lives in `app/` rather than `components/` because it value-imports server
// code, which client-side folders may not do.
export async function AccountRedesignSwitch({
  on,
  off,
}: {
  on: ReactNode;
  off: ReactNode;
}) {
  return <>{(await checkAccountRedesignFlag()) ? on : off}</>;
}
