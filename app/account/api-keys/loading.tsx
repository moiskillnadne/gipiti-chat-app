import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../_components/section-header";

const SKELETON_CLASS =
  "w-full rounded-[16px] bg-paper-3 motion-reduce:animate-none";

export default function AccountApiKeysLoading() {
  const t = useTranslations("account.apiKeys");

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      <output className="sr-only">{t("loadingLabel")}</output>
      <div aria-hidden className="flex flex-col gap-6">
        <Skeleton className={`h-44 ${SKELETON_CLASS}`} />
        <Skeleton className={`h-28 ${SKELETON_CLASS}`} />
      </div>
    </div>
  );
}
