import Link from "next/link";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

/** Where the account's own top-up button is, on a phone. */
const ACCOUNT_HREF = "/account";

const LINK_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-[12px] border px-4 text-center font-medium text-sm motion-safe:transition-colors";
const PRIMARY_CLASS = "border-ink bg-ink text-paper hover:bg-ink-2";
const OUTLINE_CLASS = "border-rule-strong bg-card text-ink hover:border-ink";

/** The look of a button or a link that acts, in the account. */
export const buildActionClass = (isPrimary: boolean): string =>
  cn(LINK_CLASS, isPrimary ? PRIMARY_CLASS : OUTLINE_CLASS);

export function ActionLink({
  href,
  label,
  isPrimary = false,
  className,
}: {
  href: string;
  label: string;
  isPrimary?: boolean;
  className?: string;
}) {
  return (
    <Link className={cn(buildActionClass(isPrimary), className)} href={href}>
      {label}
    </Link>
  );
}

/**
 * A way to top up. A desktop has the column's button beside the section, so it
 * gets words; a phone gets a link to the account, where the button is.
 */
export function TopUpAction({
  label,
  isPrimary,
}: {
  label: string;
  isPrimary?: boolean;
}) {
  const t = useTranslations("account");

  return (
    <>
      <ActionLink
        className="lg:hidden"
        href={ACCOUNT_HREF}
        isPrimary={isPrimary}
        label={label}
      />
      <span className="hidden text-ink-3 text-sm lg:inline">
        {t("topUpHint")}
      </span>
    </>
  );
}
