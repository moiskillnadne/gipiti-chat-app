import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "@/lib/i18n/translate";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { withLoginRedirect } from "@/server/http/with-login-redirect";

import { SectionHeader } from "../_components/section-header";
import { checkReferralFlag } from "../_lib/check-referral-flag";
import { requireAccountAccess } from "../_lib/require-account-access";
import { InviteView } from "./_components/invite-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account.invite");

  return { title: t("title") };
}

export default async function AccountInvitePage() {
  await requireAccountAccess();
  // Off for this visitor: the page does not exist.
  if (!(await checkReferralFlag())) {
    notFound();
  }

  const [summary, t] = await Promise.all([
    withLoginRedirect(() => createServerCaller().me.referral.get()),
    getTranslations("account.invite"),
  ]);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <SectionHeader title={t("title")} />
      <InviteView summary={summary} />
    </div>
  );
}
