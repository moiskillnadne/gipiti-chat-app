import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONE_CLASS = {
  warn: "bg-warn-soft",
  neutral: "border border-rule bg-card",
} as const;

/** A short notice of the account home, with an optional action under it. */
export function HomeNotice({
  title,
  body,
  action,
  tone,
  children,
}: {
  title: string;
  body?: string;
  action?: { href: string; label: string };
  tone: keyof typeof TONE_CLASS;
  /** What acts on the notice beyond a link, e.g. buttons. */
  children?: ReactNode;
}) {
  return (
    <section className={cn("flex gap-3 rounded-[16px] p-4", TONE_CLASS[tone])}>
      <TriangleAlert aria-hidden className="size-5 shrink-0 text-warn-ink" />
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="font-medium text-[15px]">{title}</h2>
        {body && <p className="text-ink-2 text-sm leading-[1.45]">{body}</p>}
        {action && (
          <Link
            className="-mb-2 inline-flex min-h-11 items-center self-start font-medium text-sm underline underline-offset-4"
            href={action.href}
          >
            {action.label}
          </Link>
        )}
        {children}
      </div>
    </section>
  );
}
