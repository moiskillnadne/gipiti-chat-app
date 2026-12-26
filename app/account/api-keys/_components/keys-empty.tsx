import { KeyRound, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

/** Product names, not UI text: they are the same in every language. */
const EXAMPLE_APPS = ["Cursor", "Open WebUI", "n8n"] as const;

export function KeysEmpty({
  canCreate,
  onCreate,
}: {
  canCreate: boolean;
  onCreate: (opener: HTMLElement) => void;
}) {
  const t = useTranslations("apiKeys.empty");

  return (
    <section className="flex flex-col items-center gap-3 rounded-[16px] border border-rule bg-card px-4 py-8 text-center">
      <KeyRound aria-hidden className="size-7 text-ink-2" />
      <h2 className="font-medium text-[17px]">{t("title")}</h2>
      <p className="max-w-[52ch] text-ink-2 text-sm leading-[1.5]">
        {t("text")}
      </p>
      <ul className="flex flex-wrap justify-center gap-2">
        {EXAMPLE_APPS.map((app) => (
          <li
            className="rounded-full border border-rule px-3 py-1 text-ink-2 text-xs"
            key={app}
          >
            {app}
          </li>
        ))}
      </ul>
      <Button
        className="mt-2 min-h-11"
        disabled={!canCreate}
        onClick={(event) => onCreate(event.currentTarget)}
        size="lg"
      >
        <Plus aria-hidden />
        <span>{t("createFirst")}</span>
      </Button>
    </section>
  );
}
