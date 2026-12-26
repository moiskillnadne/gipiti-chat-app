import { DesktopOnly } from "./_components/desktop-only";
import { requireAccountAccess } from "./_lib/require-account-access";
import { SpendingView } from "./spending/_components/spending-view";

export default async function AccountPage() {
  const { user } = await requireAccountAccess();

  // A phone shows the list alone here, and must not load the spend.
  return (
    <DesktopOnly>
      <SpendingView headingLevel="h2" userId={user.id} />
    </DesktopOnly>
  );
}
