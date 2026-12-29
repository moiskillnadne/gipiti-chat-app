import type { ReactNode } from "react";

/** A row of a way to sign in: unlike `SettingsRow`, it ends in a button. */
export function MethodRow({
  icon,
  label,
  description,
  children,
}: {
  icon: ReactNode;
  label: string;
  description: ReactNode;
  /** The row's button or link. */
  children: ReactNode;
}) {
  return (
    <li className="group/row flex items-center gap-3.5 pl-4">
      <span
        aria-hidden
        className="flex w-[22px] shrink-0 justify-center text-ink-2 [&>svg]:shrink-0"
      >
        {icon}
      </span>
      <span className="flex min-h-[72px] min-w-0 flex-1 items-center gap-2.5 border-rule border-b py-2 pr-4 group-last/row:border-b-0">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base leading-[1.3]">{label}</span>
          <span className="text-[13px] text-ink-3 leading-[1.4] [overflow-wrap:anywhere]">
            {description}
          </span>
        </span>
        {children}
      </span>
    </li>
  );
}
