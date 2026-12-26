import { ChevronLeftIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { PageSearchParams } from "@/app/account/_lib/build-account-address";
import { redirectToAccount } from "@/app/account/_lib/redirect-to-account";
import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { TokenHistoryTable } from "@/components/token-history-table";
import { TokenUsageSummary } from "@/components/token-usage-summary";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getTranslations } from "@/lib/i18n/translate";
import { auth } from "@/server/modules/auth/next-auth";

export default async function UsageHistoryPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  await redirectToAccount("/account/spending", searchParams);

  const t = await getTranslations("auth.subscription.history");
  const isApiKeysEnabled = await checkApiKeysFlag();

  return (
    <div className="container mx-auto max-w-4xl p-4 md:p-6">
      <div className="mb-4">
        <Link href="/subscription">
          <Button className="gap-2" variant="ghost">
            <ChevronLeftIcon size={16} />
            {t("backToSubscription")}
          </Button>
        </Link>
      </div>

      <div className="space-y-6">
        <TokenUsageSummary showHistoryButton={false} />

        {/* On phones the card's 24px padding on top of the page's 16px left the list ~240px */}
        <Card data-history-card>
          <CardHeader className="px-4 sm:px-6">
            <CardTitle>{t("title")}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <TokenHistoryTable isSourceFilterEnabled={isApiKeysEnabled} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
