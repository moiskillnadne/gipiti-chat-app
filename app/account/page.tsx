import { requireAccountAccess } from "./_lib/require-account-access";

export default async function AccountPage() {
  await requireAccountAccess();

  // Slot for «Расходы», shown here on desktop only once that section exists.
  return null;
}
