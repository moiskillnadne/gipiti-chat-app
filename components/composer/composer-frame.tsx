"use client";

import type { ReactNode, RefObject } from "react";

import { useSpendBanner } from "@/hooks/use-spend-banner";
import { ALL_ATTACH_ACCEPT } from "@/lib/attachments/attachment-accept";
import { cn } from "@/lib/utils";
import { BalanceSpendBanner } from "./balance-spend-banner";
import { DragOverlay } from "./drag-overlay";
import type { useComposerFiles } from "./use-composer-files";

type ComposerFrameProps = {
  files: ReturnType<typeof useComposerFiles>;
  fileInputRef: RefObject<HTMLInputElement>;
  formRef: RefObject<HTMLFormElement>;
  onSubmit: () => void;
  className?: string;
  children: ReactNode;
};

/**
 * The composer's shell: the balance notice joined to its top edge, the form
 * that takes dropped files, and the one file input of every source.
 */
export function ComposerFrame({
  files,
  fileInputRef,
  formRef,
  onSubmit,
  className,
  children,
}: ComposerFrameProps) {
  const spendBanner = useSpendBanner();

  return (
    <div className={cn("relative flex w-full flex-col", className)}>
      <input
        accept={ALL_ATTACH_ACCEPT}
        className="-top-4 -left-4 pointer-events-none fixed size-0.5 opacity-0"
        multiple
        onChange={files.handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />

      {spendBanner.isVisible && spendBanner.threshold !== null && (
        <BalanceSpendBanner
          onDismiss={spendBanner.dismiss}
          percent={spendBanner.percent}
          threshold={spendBanner.threshold}
        />
      )}

      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: drag-and-drop file upload requires drop handlers on the composer surface */}
      <form
        className={cn(
          "relative w-full overflow-visible rounded-[26px] border border-rule bg-card shadow-md transition-[border-color,box-shadow,background-color] duration-fast ease-canon md:rounded-[20px]",
          "focus-within:border-rule-strong focus-within:shadow-lg",
          spendBanner.isVisible && "rounded-t-none md:rounded-t-none",
          files.isDragging &&
            "border-citrus-deep bg-citrus-soft shadow-[0_0_0_4px_var(--citrus-soft),var(--shadow-lg)]"
        )}
        onDragEnter={files.handleDragEnter}
        onDragLeave={files.handleDragLeave}
        onDragOver={files.handleDragOver}
        onDrop={files.handleDrop}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        ref={formRef}
      >
        {children}
        {files.isDragging && <DragOverlay />}
      </form>
    </div>
  );
}
