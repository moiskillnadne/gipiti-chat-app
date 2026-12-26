import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../_components/section-header";

const SKELETON_CLASS = "bg-paper-3 motion-reduce:animate-none";

export default function AccountSubscriptionLoading() {
  const t = useTranslations("account.subscription");

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      <div aria-hidden className="flex flex-col gap-6">
        <Skeleton className={`h-20 w-full ${SKELETON_CLASS}`} />
        <Skeleton className={`h-44 w-full rounded-[16px] ${SKELETON_CLASS}`} />
        <Skeleton className={`h-44 w-full rounded-[16px] ${SKELETON_CLASS}`} />
      </div>
    </div>
  );
}
