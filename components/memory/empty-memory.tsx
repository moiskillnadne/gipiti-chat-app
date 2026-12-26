import { useTranslations } from "@/lib/i18n/translate";

export function EmptyMemory({
  isEnabled,
  isProject,
}: {
  isEnabled: boolean;
  isProject: boolean;
}) {
  const t = useTranslations("memory");
  const hintKey = isProject ? "emptyProject" : "emptyAccount";

  return (
    <div className="flex flex-col gap-1.5 px-1 py-7">
      <p className="font-medium text-ink text-lg">{t("empty")}</p>
      <p className="max-w-[460px] text-[15px] text-ink-3 leading-normal">
        {t(isEnabled ? hintKey : "emptyOff")}
      </p>
    </div>
  );
}
