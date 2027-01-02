"use client";

import { motion } from "framer-motion";
import type { ReactNode, RefObject } from "react";

import { ConsentBanner } from "@/components/email-preferences/consent-banner";
import { useConsentBanner } from "@/components/email-preferences/use-consent-banner";
import { useSpendBanner } from "@/hooks/use-spend-banner";
import { ALL_ATTACH_ACCEPT } from "@/lib/attachments/attachment-accept";
import { cn } from "@/lib/utils";
import { BalanceSpendBanner } from "./balance-spend-banner";
import type { ComposerMotion } from "./composer-motion";
import { DragOverlay } from "./drag-overlay";
import type { ComposerExpansion } from "./use-composer-expansion";
import type { useComposerFiles } from "./use-composer-files";

const PHONE_RADIUS_PX = 26;
/** A mouse or a trackpad: focusing the text opens no on-screen keyboard. */
const FINE_POINTER_QUERY = "(pointer: fine)";

/**
 * Below `md` the form is a grid: «+», the text and the main button in one row
 * at rest; the text on its own row once expanded.
 */
const GRID_CLASS =
  "group/composer max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:gap-x-1.5 max-md:[grid-template-areas:'files_files_files'_'plus_text_main'] max-md:data-[expanded=true]:[grid-template-areas:'files_files_files'_'text_text_text'_'plus_model_main'] max-md:[-webkit-tap-highlight-color:transparent]";

type ComposerFrameProps = {
  files: ReturnType<typeof useComposerFiles>;
  fileInputRef: RefObject<HTMLInputElement>;
  formRef: RefObject<HTMLFormElement>;
  onSubmit: () => void;
  expansion: ComposerExpansion;
  motion: ComposerMotion;
  /** Off until the restored draft is on screen. */
  isAnimated: boolean;
  isPhone: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * The composer's shell: the balance notice (or, in an empty new chat, the
 * question about the letters) joined to its top edge, the form
 * that takes dropped files, and the one file input of every source.
 */
export function ComposerFrame({
  files,
  fileInputRef,
  formRef,
  onSubmit,
  expansion,
  motion: composerMotion,
  isAnimated,
  isPhone,
  className,
  children,
}: ComposerFrameProps) {
  const spendBanner = useSpendBanner();
  const consentBanner = useConsentBanner({
    isSpendBannerVisible: spendBanner.isVisible,
  });
  const hasBanner = spendBanner.isVisible || consentBanner.isVisible;
  // The close button goes with the question; on touch the focus is left alone.
  const closeConsentBanner = (): void => {
    consentBanner.close();
    if (window.matchMedia(FINE_POINTER_QUERY).matches) {
      formRef.current?.querySelector("textarea")?.focus();
    }
  };
  const topRadius = hasBanner ? 0 : PHONE_RADIUS_PX;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: holds the focus on the text, takes no action
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: holds the focus on the text, takes no action
    <div
      className={cn("relative flex w-full flex-col", className)}
      onMouseDown={expansion.onMouseDown}
    >
      <input
        accept={ALL_ATTACH_ACCEPT}
        className="-top-4 -left-4 pointer-events-none fixed size-0.5 opacity-0"
        multiple
        onChange={files.handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />

      {spendBanner.isVisible && (
        <BalanceSpendBanner
          offer={spendBanner.offer}
          onDismiss={spendBanner.dismiss}
          percent={spendBanner.percent}
          threshold={spendBanner.threshold}
        />
      )}

      {consentBanner.isVisible && (
        <ConsentBanner
          accept={consentBanner.accept}
          close={closeConsentBanner}
          email={consentBanner.email}
          phase={consentBanner.phase}
        />
      )}

      <motion.form
        {...composerMotion}
        className={cn(
          "relative w-full overflow-visible rounded-[26px] border border-rule bg-card shadow-md transition-[border-color,box-shadow,background-color] duration-fast ease-canon md:rounded-[20px]",
          "focus-within:border-rule-strong focus-within:shadow-lg",
          GRID_CLASS,
          hasBanner && "rounded-t-none md:rounded-t-none",
          files.isDragging &&
            "border-citrus-deep bg-citrus-soft shadow-[0_0_0_4px_var(--citrus-soft),var(--shadow-lg)]"
        )}
        data-animated={isAnimated}
        data-expanded={expansion.isExpanded}
        data-moving={expansion.isMoving}
        onBlur={expansion.onBlur}
        onDragEnter={files.handleDragEnter}
        onDragLeave={files.handleDragLeave}
        onDragOver={files.handleDragOver}
        onDrop={files.handleDrop}
        onFocus={expansion.onFocus}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        ref={formRef}
        // Motion keeps the corners round while it scales the form only when
        // they are in `style`.
        style={
          isPhone
            ? {
                borderTopLeftRadius: topRadius,
                borderTopRightRadius: topRadius,
                borderBottomLeftRadius: PHONE_RADIUS_PX,
                borderBottomRightRadius: PHONE_RADIUS_PX,
              }
            : undefined
        }
      >
        {children}
        {files.isDragging && <DragOverlay />}
      </motion.form>
    </div>
  );
}
