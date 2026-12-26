import { SettingsGroup } from "../../_components/settings-group";
import type { DayGroup } from "../_lib/build-day-groups";
import { MoneyRow } from "./money-row";

/** The rows of each day as a card under its date. */
export function DayGroups({ groups }: { groups: DayGroup[] }) {
  return (
    <>
      {groups.map((group) => (
        <section className="flex flex-col gap-2" key={group.key}>
          <h2 className="px-4 text-ink-3 text-sm">{group.label}</h2>
          <SettingsGroup>
            {group.rows.map(({ key, ...row }) => (
              <MoneyRow key={key} {...row} />
            ))}
          </SettingsGroup>
        </section>
      ))}
    </>
  );
}
