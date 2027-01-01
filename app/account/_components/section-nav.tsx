"use client";

import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { track } from "@/client/shared/analytics/analytics";
import type { AnalyticsEventProps } from "@/core/analytics/events";
import { useTranslations } from "@/lib/i18n/translate";
import type { AccountSectionRow, SectionValue } from "../_lib/account-sections";
import { useIsDesktop } from "../_lib/use-is-desktop";
import { SettingsGroup } from "./settings-group";
import { SettingsRow } from "./settings-row";

export type SectionNavRow = {
  id: AccountSectionRow["id"];
  segment: string | null;
  /** An element, not a component: it crosses from the server. */
  icon: ReactNode;
  label: string;
  href: string;
  value: SectionValue | null;
};

/** What analytics calls a section: renaming one must not change the data. */
const EVENT_SECTIONS: Record<
  AccountSectionRow["id"],
  AnalyticsEventProps<"account_section_opened">["section"]
> = {
  subscription: "subscription",
  spending: "spending",
  invite: "invite",
  memory: "memory",
  integrations: "integrations",
  apiKeys: "api_keys",
  security: "security",
  app: "app",
  help: "help",
};

/** The section `/account` itself shows on a desktop. */
const HOME_SEGMENT = "spending";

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
  const pathname = usePathname();
  // A desktop `/account` shows «Расходы» beside the list; a phone shows none.
  const isDesktop = useIsDesktop();
  const currentSegment = segment ?? (isDesktop ? HOME_SEGMENT : null);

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
                action={{
                  href: row.href,
                  onFollow: () =>
                    track("account_section_opened", {
                      section: EVENT_SECTIONS[row.id],
                    }),
                }}
                currentAs={pathname === row.href ? "page" : "true"}
                icon={row.icon}
                isCurrent={
                  currentSegment !== null && row.segment === currentSegment
                }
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
