import { Brain } from "lucide-react";

import { cn } from "@/lib/utils";

/** The account memory's tile; a project has its own colour and letter. */
export function AccountMemoryIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-ink text-citrus",
        className
      )}
    >
      <Brain className="size-[22px] md:size-5" strokeWidth={1.6} />
    </span>
  );
}
