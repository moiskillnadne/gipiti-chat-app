import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { MouseEvent, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

/** What pressing a row does; a row without an action is static. */
export type SettingsRowAction =
  | { href: string; onFollow?: () => void }
  | {
      onClick: (event: MouseEvent<HTMLButtonElement>) => void;
      buttonRef?: Ref<HTMLButtonElement>;
    }
  | {
      formAction: (formData: FormData) => void;
      hiddenFields: Record<string, string>;
      isDisabled: boolean;
    };

export type SettingsRowProps = {
  icon: ReactNode;
  label: string;
  description?: ReactNode;
  value?: ReactNode;
  valueTone?: "default" | "success" | "danger";
  isDanger?: boolean;
  isCurrent?: boolean;
  /** `true` for a current row that is not the page itself. */
  currentAs?: "page" | "true";
  isSidebarOnDesktop?: boolean;
  /** Off for a row that acts in place rather than leading somewhere. */
  hasChevron?: boolean;
  action?: SettingsRowAction;
};

const TONE_CLASS = {
  default: "text-ink-3",
  success: "text-success-ink",
  danger: "text-danger-ink",
} as const;

const ROW_CLASS =
  "flex w-full items-center gap-3.5 pl-4 text-left -outline-offset-2";
const PRESSABLE_CLASS =
  "cursor-pointer hover:bg-paper-2 disabled:cursor-progress disabled:opacity-60 motion-safe:transition-colors";
const SIDEBAR_CLASS = "lg:gap-3 lg:rounded-[10px] lg:px-3 lg:hover:bg-paper-3";

export function SettingsRow({
  icon,
  label,
  description,
  value,
  valueTone = "default",
  isDanger = false,
  isCurrent = false,
  currentAs = "page",
  isSidebarOnDesktop = false,
  hasChevron = true,
  action,
}: SettingsRowProps) {
  const className = cn(
    ROW_CLASS,
    action && PRESSABLE_CLASS,
    isSidebarOnDesktop && SIDEBAR_CLASS,
    isCurrent && "lg:bg-paper-3",
    isDanger && "text-danger-ink"
  );
  const content = (
    <>
      <span
        aria-hidden
        className={cn(
          "flex w-[22px] shrink-0 justify-center [&_svg]:size-5",
          isDanger ? "text-danger-ink" : "text-ink-2",
          isSidebarOnDesktop && "lg:w-[18px] lg:[&_svg]:size-[18px]"
        )}
      >
        {icon}
      </span>
      <span
        className={cn(
          "flex min-h-14 min-w-0 flex-1 items-center gap-2.5 border-rule border-b py-2 pr-4 group-last/row:border-b-0",
          isSidebarOnDesktop && "lg:min-h-11 lg:border-b-0 lg:py-1 lg:pr-0"
        )}
      >
        {/* Never narrower than its longest word: the value gives way first. */}
        <span className="flex min-w-min flex-1 flex-col gap-0.5">
          <span
            className={cn(
              "text-base leading-[1.3]",
              // A single word such as «API-ключи» must not break at its hyphen.
              !label.includes(" ") && "whitespace-nowrap",
              isSidebarOnDesktop && "lg:text-[15px]"
            )}
          >
            {label}
          </span>
          {description && (
            <span className="text-[13px] text-ink-3 leading-[1.4]">
              {description}
            </span>
          )}
        </span>
        {value && (
          <span
            className={cn(
              // Wraps when narrow: a cut value would lose its amount or date.
              "min-w-0 max-w-[62%] text-right text-[15px] tabular-nums",
              TONE_CLASS[valueTone],
              isSidebarOnDesktop && "lg:text-[13px]"
            )}
          >
            {value}
          </span>
        )}
        {action && hasChevron && (
          <ChevronRight
            aria-hidden
            className={cn(
              "size-[18px] shrink-0 text-ink-3",
              isSidebarOnDesktop && "lg:hidden"
            )}
          />
        )}
      </span>
    </>
  );

  return (
    <li className="group/row">
      {!action && <div className={className}>{content}</div>}
      {action && "href" in action && (
        <Link
          aria-current={isCurrent ? currentAs : undefined}
          className={className}
          href={action.href}
          onClick={action.onFollow}
        >
          {content}
        </Link>
      )}
      {action && "onClick" in action && (
        <button
          className={className}
          onClick={action.onClick}
          ref={action.buttonRef}
          type="button"
        >
          {content}
        </button>
      )}
      {action && "formAction" in action && (
        <form action={action.formAction}>
          {Object.entries(action.hiddenFields).map(([name, fieldValue]) => (
            <input key={name} name={name} type="hidden" value={fieldValue} />
          ))}
          <button
            className={className}
            disabled={action.isDisabled}
            type="submit"
          >
            {content}
          </button>
        </form>
      )}
    </li>
  );
}
