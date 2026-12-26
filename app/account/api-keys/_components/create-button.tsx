import { Plus } from "lucide-react";
import { useTranslations } from "@/lib/i18n/translate";
import { CREATE_NOTE_ID } from "./create-note";

/**
 * «Создать ключ» beside the title: a square «+» on a phone. Outlined, because
 * the one filled button of a desktop screen is the column's «Пополнить».
 */
export function CreateButton({
  isBlocked,
  onCreate,
}: {
  isBlocked: boolean;
  onCreate: (opener: HTMLElement) => void;
}) {
  const t = useTranslations("account.apiKeys");

  return (
    <button
      aria-describedby={isBlocked ? CREATE_NOTE_ID : undefined}
      aria-label={t("create")}
      className="flex size-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-rule bg-card font-medium text-[15px] hover:border-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-rule lg:w-auto lg:px-4"
      disabled={isBlocked}
      onClick={(event) => onCreate(event.currentTarget)}
      type="button"
    >
      <Plus aria-hidden className="size-5" />
      <span className="hidden lg:inline">{t("create")}</span>
    </button>
  );
}
