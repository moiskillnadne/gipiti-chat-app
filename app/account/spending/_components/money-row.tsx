import Link from "next/link";
import { cn } from "@/lib/utils";
import type { MoneyRowData } from "../_lib/build-day-groups";

const ROW_CLASS = "flex w-full pl-4 text-left -outline-offset-2";

/** One line of money: what it was, and how much. */
export function MoneyRow({
  title,
  details,
  amountText,
  isCredit = false,
  href,
}: Omit<MoneyRowData, "key">) {
  const content = (
    <span className="flex min-h-[60px] min-w-0 flex-1 items-center gap-2.5 border-rule border-b py-2.5 pr-4 group-last/row:border-b-0">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* It may be a chat's title or a key's name, which Webvisor must not record. */}
        <span className="ym-hide-content text-base leading-[1.3] [overflow-wrap:anywhere]">
          {title}
        </span>
        {details && (
          <span className="text-[13px] text-ink-3 leading-[1.4]">
            {details}
          </span>
        )}
      </span>
      {amountText && (
        <span
          className={cn(
            "whitespace-nowrap text-[15px] tabular-nums",
            isCredit && "text-success-ink"
          )}
        >
          {amountText}
        </span>
      )}
    </span>
  );

  return (
    <li className="group/row">
      {href ? (
        <Link
          className={cn(
            ROW_CLASS,
            "hover:bg-paper-2 motion-safe:transition-colors"
          )}
          href={href}
        >
          {content}
        </Link>
      ) : (
        <div className={ROW_CLASS}>{content}</div>
      )}
    </li>
  );
}
