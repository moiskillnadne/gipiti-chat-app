"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { TrashIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useDeleteAllChats } from "@/components/use-delete-all-chats";
import { useTranslations } from "@/lib/i18n/translate";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/** The sidebar's trash icon and its confirmation. */
export function DeleteAllChatsButton() {
  const t = useTranslations("chat.sidebar");
  const tCommon = useTranslations("common.buttons");
  const router = useRouter();
  const deleteAllChats = useDeleteAllChats();
  const [showDeleteAllDialog, setShowDeleteAllDialog] = useState(false);
  const deleteAllButtonRef = useRef<HTMLButtonElement>(null);

  const handleDeleteAll = async () => {
    const areChatsDeleted = await deleteAllChats();

    if (areChatsDeleted) {
      router.push("/");
      setShowDeleteAllDialog(false);
    }
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* The tooltip repeats the name, so it must not also become the description */}
          <Button
            aria-describedby={undefined}
            aria-label={t("deleteAllChats")}
            className="size-[26px] rounded-sm p-0 text-ink-3 hover:bg-paper-3 hover:text-ink"
            onClick={() => setShowDeleteAllDialog(true)}
            ref={deleteAllButtonRef}
            type="button"
            variant="ghost"
          >
            <TrashIcon size={14} />
          </Button>
        </TooltipTrigger>
        <TooltipContent align="end" className="hidden md:block">
          {t("deleteAllChats")}
        </TooltipContent>
      </Tooltip>

      <AlertDialog
        onOpenChange={setShowDeleteAllDialog}
        open={showDeleteAllDialog}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // Opened from state, not a Trigger, so Radix has no element to return focus to
            event.preventDefault();
            deleteAllButtonRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteAllDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteAllDialogDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteAll}>
              {t("deleteAllButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
