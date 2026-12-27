import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../../_components/section-header";

const SKELETON_CLASS =
  "w-full rounded-[16px] bg-paper-3 motion-reduce:animate-none";

export default function AccountApiKeysDocsLoading() {
  const t = useTranslations("account.apiKeys");

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        back={{
          href: "/account/api-keys",
          label: t("docsBack"),
          parent: t("title"),
        }}
        title={t("docsTitle")}
      />
      <div aria-hidden className="flex flex-col gap-4">
        <Skeleton className={`h-56 ${SKELETON_CLASS}`} />
        <Skeleton className={`h-80 ${SKELETON_CLASS}`} />
      </div>
    </div>
  );
}
