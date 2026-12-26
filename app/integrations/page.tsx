import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import { AccountPageTopNav } from "@/components/account-page-top-nav";
import { getTranslations } from "@/lib/i18n/translate";
import { createServerCaller } from "@/server/api/_kit/server-caller";
import { auth } from "@/server/modules/auth/next-auth";
import { IntegrationsView } from "./_components/integrations-view";
import { checkIntegrationsFlag } from "./_lib/check-integrations-flag";
import { readConnectionNotice } from "./_lib/connection-notice";

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations("integrations");

  return { title: t("title"), robots: { index: false } };
};

type IntegrationsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function IntegrationsPage({
  searchParams,
}: IntegrationsPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }
  // Off for this visitor: the page does not exist.
  if (!(await checkIntegrationsFlag())) {
    notFound();
  }

  const api = createServerCaller();
  const [list, params, t] = await Promise.all([
    withLoginRedirect(() => api.me.integrations.list()),
    searchParams,
    getTranslations("integrations"),
  ]);

  return (
    <>
      <AccountPageTopNav backHref="/chat" currentLabelKey="integrations" />
      <main className={dash.body}>
        <header className={dash.head}>
          <div>
            <h1 className={dash.headTitle}>{t("title")}</h1>
            <p className={dash.headLede}>{t("lede")}</p>
          </div>
        </header>
        <IntegrationsView
          initialData={list}
          notice={readConnectionNotice(params)}
        />
      </main>
    </>
  );
}
