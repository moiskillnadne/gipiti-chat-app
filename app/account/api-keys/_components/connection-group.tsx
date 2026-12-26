"use client";

import { BookOpen, Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { useCopyToClipboard } from "@/app/api-keys/_components/use-copy-to-clipboard";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";

const DOCS_HREF = "/account/api-keys/docs";

/** The address an app connects to, and the way to the instruction. */
export function ConnectionGroup({ baseUrl }: { baseUrl: string }) {
  const t = useTranslations("account.apiKeys");
  const { isCopied, copy } = useCopyToClipboard();

  const handleCopy = async (): Promise<void> => {
    if (!(await copy(baseUrl))) {
      toast.error(t("copyFailed"));
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-4 text-ink-3 text-sm">{t("connectionTitle")}</h2>
      <SettingsGroup>
        <li className="ml-4 flex min-h-14 items-center gap-2.5 border-rule border-b py-2 pr-2">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-base leading-[1.3]">{t("address")}</span>
            <span
              className="break-all font-mono text-[13px] text-ink-2"
              translate="no"
            >
              {baseUrl}
            </span>
          </span>
          <span aria-live="polite" className="text-[13px] text-ink-3">
            {isCopied && <span>{t("copied")}</span>}
          </span>
          <button
            aria-label={t("copyAddress")}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-ink-2 hover:bg-paper-2"
            onClick={handleCopy}
            type="button"
          >
            {isCopied ? (
              <Check aria-hidden className="size-[18px]" />
            ) : (
              <Copy aria-hidden className="size-[18px]" />
            )}
          </button>
        </li>
        <SettingsRow
          action={{ href: DOCS_HREF }}
          icon={<BookOpen />}
          label={t("docsLink")}
        />
      </SettingsGroup>
    </section>
  );
}
