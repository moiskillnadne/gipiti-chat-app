"use client";

import { useState } from "react";
import type { ResumeDialogData } from "@/app/account/subscription/_components/manage-types";
import { ResumeDialog } from "@/app/account/subscription/_components/resume-dialog";
import dash from "@/components/billing/dashboard.module.css";
import { RefreshIcon } from "@/components/billing/icons";

type ResumeButtonProps = {
  data: ResumeDialogData;
  label: string;
  variant: "primary" | "outline";
};

export function ResumeButton({ data, label, variant }: ResumeButtonProps) {
  const [isOpen, setIsOpen] = useState(false);

  const variantClass =
    variant === "primary" ? dash.btnPrimary : dash.btnOutline;

  return (
    <>
      <button
        className={`${dash.btn} ${variantClass} ${dash.btnSm}`}
        onClick={() => setIsOpen(true)}
        type="button"
      >
        {variant === "primary" && <RefreshIcon aria-label={label} />}
        {label}
      </button>
      <ResumeDialog data={data} isOpen={isOpen} onOpenChange={setIsOpen} />
    </>
  );
}
