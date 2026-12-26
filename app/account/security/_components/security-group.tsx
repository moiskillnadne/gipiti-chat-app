import { type ReactNode, useId } from "react";

import { SettingsGroup } from "../../_components/settings-group";

/** A named group of rows, with an optional note under it. */
export function SecurityGroup({
  title,
  note,
  children,
}: {
  title: string;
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
