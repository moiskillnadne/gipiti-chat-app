import { type ReactNode, useId } from "react";

import { SettingsGroup } from "./settings-group";

/** A named group of rows, with an optional note under it. */
export function NamedGroup({
  title,
  note,
  children,
}: {
  title: ReactNode;
  note?: string;
  children: ReactNode;
}) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 className="px-4 text-ink-3 text-sm" id={headingId}>
        {title}
      </h2>
      <SettingsGroup>{children}</SettingsGroup>
      {note && (
        <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">{note}</p>
      )}
    </section>
  );
}
