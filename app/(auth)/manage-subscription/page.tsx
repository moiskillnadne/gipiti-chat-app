import { redirect } from "next/navigation";
import { AccountPageTopNav } from "@/components/account-page-top-nav";
import { auth } from "@/server/modules/auth/next-auth";
import { loadPurchasePageData } from "./_lib/load-purchase-page-data";
import { ManageSubscriptionPageClient } from "./manage-subscription-page-client";

export default async function ManageSubscriptionPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const { offer, minorUnits } = await loadPurchasePageData();

  return (
    <>
      <AccountPageTopNav currentLabelKey="subscription" />
      <ManageSubscriptionPageClient minorUnits={minorUnits} offer={offer} />
    </>
  );
}
