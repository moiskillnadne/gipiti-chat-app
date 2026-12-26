"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import type { SectionValue } from "../_lib/account-sections";
import { SettingsGroup } from "./settings-group";
import { SettingsRow } from "./settings-row";

export type SectionNavRow = {
  id: string;
  segment: string | null;
  /** An element, not a component: it crosses from the server. */
  icon: ReactNode;
  label: string;
  href: string;
  value: SectionValue | null;
};

/** Both wordings are in the page; the breakpoint picks one. */
const renderValue = (value: SectionValue): ReactNode =>
  value.shortText ? (
    <>
      <span className="lg:hidden">{value.text}</span>
      <span className="hidden lg:inline">{value.shortText}</span>
    </>
  ) : (
    value.text
  );

export function SectionNav({ groups }: { groups: SectionNavRow[][] }) {
  const t = useTranslations("account");
  const segment = useSelectedLayoutSegment();

  return (
    <nav aria-label={t("navLabel")} className="flex flex-col gap-5 lg:gap-0.5">
      {groups.map((rows, groupIndex) => (
        <Fragment key={rows[0]?.id}>
          {groupIndex > 0 && (
            <div
              aria-hidden
              className="mx-3 my-2 hidden h-px bg-rule lg:block"
            />
          )}
          <SettingsGroup isSidebarOnDesktop>
            {rows.map((row) => (
              <SettingsRow
                action={{ href: row.href }}
                icon={row.icon}
                isCurrent={segment !== null && row.segment === segment}
                isSidebarOnDesktop
                key={row.id}
                label={row.label}
                value={row.value && renderValue(row.value)}
                valueTone={row.value?.tone}
              />
            ))}
          </SettingsGroup>
        </Fragment>
      ))}
    </nav>
  );
}
