"use client";

import { Check, TriangleAlert } from "lucide-react";
import { useEffect } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { ReturnNotice } from "../_lib/return-notice";

/** Takes the result of a trip to a service out of the address bar. */
export const useCleanedAddress = (): void => {
  useEffect(() => {
    // A tick later: Next patches `history.replaceState` in an effect of the
    // router, which runs after this one. Called before that, the router would
    // keep the old address, break Back and bring the parameters back.
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      const names = ["linked", "failed", "via"];
      if (!names.some((name) => url.searchParams.has(name))) {
        return;
      }
      for (const name of names) {
        url.searchParams.delete(name);
      }
      window.history.replaceState(null, "", url);
    }, 0);

    return () => clearTimeout(timer);
  }, []);
};

/** A refusal of the screen itself, in the look of a failed return. */
export function DangerNotice({
  title,
  body,
  testId,
}: {
  title: string;
  body?: string;
  testId?: string;
}) {
  return (
    <div
      className="flex gap-3 rounded-[16px] bg-danger-soft p-4 text-[15px] text-danger-ink leading-[1.45]"
      data-testid={testId}
      role="alert"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <p className="flex min-w-0 flex-col">
        <span className={body ? "font-medium" : undefined}>{title}</span>
        {body && <span>{body}</span>}
      </p>
    </div>
  );
}

export function ReturnNoticeBox({ notice }: { notice: ReturnNotice }) {
  const t = useTranslations("account.security.methods");
  const tServices = useTranslations("auth.external.services");
  const service = tServices(notice.provider);

  if (notice.kind === "failed") {
    return (
      <DangerNotice
        body={t(`linkFailed.${notice.code}.body`, { service })}
        testId="return-notice"
        title={t(`linkFailed.${notice.code}.title`, { service })}
      />
    );
  }

  return (
    <output
      className="flex gap-3 rounded-[16px] bg-success-soft p-4 text-[15px] text-success-ink leading-[1.45]"
      data-testid="return-notice"
    >
      <Check aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span>{t("linked", { service })}</span>
    </output>
  );
}
