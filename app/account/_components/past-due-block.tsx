import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { PastDueText } from "../_lib/build-past-due";

const PAYMENT_HREF = "/manage-subscription";

/** The failed payment, above the balance, with the screen's primary button. */
export function PastDueBlock({
  title,
  body,
  label,
  actionLabel,
}: PastDueText & { label: string; actionLabel: string }) {
  return (
    <section
      aria-label={label}
      className="flex flex-col gap-3.5 rounded-[16px] bg-danger-soft p-4"
    >
      <div className="flex gap-3">
        <TriangleAlert
          aria-hidden
          className="size-5 shrink-0 text-danger-ink"
        />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-medium text-base">{title}</h2>
          <p className="text-ink-2 text-sm leading-[1.45]">{body}</p>
        </div>
      </div>
      <Link
        className="flex h-12 items-center justify-center rounded-[12px] bg-ink font-medium text-[15px] text-paper hover:bg-ink-2"
        href={PAYMENT_HREF}
      >
        {actionLabel}
      </Link>
    </section>
  );
}
