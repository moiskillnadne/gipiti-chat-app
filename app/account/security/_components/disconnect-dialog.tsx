"use client";

import { useIsNarrow } from "@/components/projects/hooks/use-is-narrow";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { useSheetDragStart } from "@/components/ui/bottom-sheet/sheet-drag-context";
import { useTranslations } from "@/lib/i18n/translate";
import { buildActionClass } from "../../_components/access-links";
import { ConfirmDialog } from "../../_components/confirm-dialog";
import {
  listRemainingMethods,
  type MethodsView,
} from "../_lib/sign-in-methods";
import { buildControlRef } from "./control-ref";
import type { useDisconnect } from "./use-disconnect";

const SHEET_BUTTON = "min-h-12 w-full aria-disabled:opacity-50";

/** The sheet is dragged down by it. */
function Grip() {
  const startSheetDrag = useSheetDragStart();

  return (
    <div
      aria-hidden
      className="-mt-2.5 flex h-6 shrink-0 touch-none items-center justify-center"
      onPointerDown={startSheetDrag ?? undefined}
    >
      <span className="h-1 w-9 rounded-full bg-rule-strong" />
    </div>
  );
}

/** A bottom sheet on a phone, a centred dialog from 768px. */
export function DisconnectDialog({
  view,
  disconnect,
}: {
  view: MethodsView;
  disconnect: ReturnType<typeof useDisconnect>;
}) {
  const t = useTranslations("account.security.methods");
  const tServices = useTranslations("auth.external.services");
  const isNarrow = useIsNarrow();
  const { provider, isOpen, isPending, errorText } = disconnect;

  if (!provider || isNarrow === undefined) {
    return null;
  }

  const service = tServices(provider);
  const rest = listRemainingMethods(view, provider).map((method) =>
    method === "password" ? t("disconnectRestPassword") : tServices(method)
  );
  const isAvailable = view.services.some(
    (row) => row.provider === provider && row.isAvailable
  );
  const description = [
    rest.length > 0 &&
      t(rest.length > 1 ? "disconnectBodyMany" : "disconnectBody", {
        service,
        rest: rest.join(t("restJoin")),
      }),
    isAvailable && t("disconnectAgain", { service }),
  ]
    .filter(Boolean)
    .join(" ");
  const title = t("disconnectTitle", { service });
  const returnRef = buildControlRef(provider);

  if (!isNarrow) {
    return (
      <ConfirmDialog
        actionLabel={t("disconnect")}
        description={description}
        errorText={errorText}
        isOpen={isOpen}
        isPending={isPending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnRef.current?.focus();
        }}
        onConfirm={disconnect.confirm}
        onOpenChange={disconnect.close}
        title={title}
      />
    );
  }

  return (
    <BottomSheet
      isLocked={isPending}
      isOpen={isOpen}
      onOpenChange={() => {
        if (!isPending) {
          disconnect.close();
        }
      }}
      title={title}
      triggerRef={returnRef}
    >
      <div className="flex max-h-[var(--sheet-max-height)] flex-col gap-3 overflow-y-auto px-4 pt-2.5 pb-[var(--sheet-bottom-space)]">
        <Grip />
        <h2 className="px-1 pt-2 font-medium text-xl">{title}</h2>
        <p className="px-1 text-[15px] text-ink-2 leading-[1.5]">
          {description}
        </p>
        {errorText && (
          <p className="px-1 text-danger-ink text-sm" role="alert">
            {errorText}
          </p>
        )}
        <button
          aria-disabled={isPending}
          className={`${buildActionClass(true)} ${SHEET_BUTTON} mt-1.5`}
          onClick={disconnect.confirm}
          type="button"
        >
          {t("disconnect")}
        </button>
        <button
          className={`${buildActionClass(false)} ${SHEET_BUTTON}`}
          onClick={() => {
            if (!isPending) {
              disconnect.close();
            }
          }}
          type="button"
        >
          {t("cancel")}
        </button>
      </div>
    </BottomSheet>
  );
}
