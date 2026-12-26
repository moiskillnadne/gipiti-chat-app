import type { Metadata } from "next";

import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import { getTranslations } from "@/lib/i18n/translate";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { SectionHeader } from "../_components/section-header";
import { requireAccountAccess } from "../_lib/require-account-access";
import { DataGroup } from "./_components/data-group";
import { DocumentsGroup } from "./_components/documents-group";
import { SignInGroup } from "./_components/sign-in-group";
import { SignOutRow } from "./_components/sign-out-row";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account.security");

  return { title: t("title") };
}

export default async function AccountSecurityPage() {
  await requireAccountAccess();
  // Read from the database: the session's `emailVerified` is a sign-in snapshot.
  const [me, hasApiKeys, t] = await Promise.all([
    withLoginRedirect(() => createServerCaller().me.get()),
    checkApiKeysFlag(),
    getTranslations("account.security"),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      <SignInGroup
        email={me.email}
        hasApiKeys={hasApiKeys}
        isEmailVerified={me.emailVerified}
      />
      <DataGroup />
      <DocumentsGroup />
      <SignOutRow />
    </div>
  );
}
