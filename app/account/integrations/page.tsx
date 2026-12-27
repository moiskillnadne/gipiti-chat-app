import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import { getTranslations } from "@/lib/i18n/translate";
import { createServerCaller } from "@/server/api/_kit/server-caller";

import { SectionHeader } from "../_components/section-header";
import { requireAccountAccess } from "../_lib/require-account-access";
import { IntegrationsView } from "./_components/integrations-view";
import { checkIntegrationsFlag } from "./_lib/check-integrations-flag";
import { readConnectionNotice } from "./_lib/connection-notice";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("integrations");

  return { title: t("title") };
}

type AccountIntegrationsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AccountIntegrationsPage({
  searchParams,
}: AccountIntegrationsPageProps) {
  await requireAccountAccess();
  // Off for this visitor: the page does not exist.
  if (!(await checkIntegrationsFlag())) {
    notFound();
  }

  const api = createServerCaller();
  const [[list, me], params, t] = await Promise.all([
    withLoginRedirect(() =>
      Promise.all([api.me.integrations.list(), api.me.get()])
    ),
    searchParams,
    getTranslations("integrations"),
  ]);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <SectionHeader title={t("title")} />
      <p className="px-1 text-[15px] text-ink-3 leading-normal">{t("lede")}</p>
      <IntegrationsView
        canTopUp={me.topup !== null}
        initialData={list}
        notice={readConnectionNotice(params)}
      />
    </div>
  );
}
