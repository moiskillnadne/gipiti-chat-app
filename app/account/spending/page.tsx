import { requireAccountAccess } from "../_lib/require-account-access";
import { SpendingView } from "./_components/spending-view";

export default async function SpendingPage() {
  const { user } = await requireAccountAccess();

  return <SpendingView userId={user.id} />;
}
