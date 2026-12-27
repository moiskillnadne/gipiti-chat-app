import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../_components/section-header";

const SKELETON_CLASS = "bg-paper-3 motion-reduce:animate-none";

export default function AccountIntegrationsLoading() {
  const t = useTranslations("integrations");

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      <div aria-hidden className="flex flex-col gap-6">
        <Skeleton className={`h-12 w-full ${SKELETON_CLASS}`} />
        <Skeleton className={`h-64 w-full rounded-[16px] ${SKELETON_CLASS}`} />
      </div>
    </div>
  );
}
