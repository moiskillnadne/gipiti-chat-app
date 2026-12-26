import { ChevronRight, KeyRound } from "lucide-react";
import type { KeyRowData } from "../_lib/build-key-row";

/**
 * The rows of the key list. Not `SettingsRow`: a key's name is the user's own
 * text and must be able to break anywhere.
 */
export function KeyRows({
  rows,
  onOpen,
}: {
  rows: KeyRowData[];
  onOpen: (keyId: string, opener: HTMLElement) => void;
}) {
  return (
    <ul className="overflow-hidden rounded-[16px] border border-rule bg-card">
      {rows.map((row) => (
        <li className="group/row" key={row.id}>
          <button
            className="-outline-offset-2 flex w-full cursor-pointer items-center gap-3.5 pl-4 text-left hover:bg-paper-2 motion-safe:transition-colors"
            onClick={(event) => onOpen(row.id, event.currentTarget)}
            type="button"
          >
            <KeyRound aria-hidden className="size-5 shrink-0 text-ink-2" />
            <span className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 border-rule border-b py-2 pr-4 group-last/row:border-b-0">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-base leading-[1.3] [overflow-wrap:anywhere]">
                  {row.name}
                </span>
                <span
                  className="font-mono text-ink-3 text-xs [overflow-wrap:anywhere] max-[359px]:text-[11px]"
                  translate="no"
                >
                  {row.mask}
                </span>
                <span className="text-[13px] text-ink-3 leading-[1.4]">
                  {row.details}
                </span>
              </span>
              <span className="whitespace-nowrap text-right text-[15px] text-ink-3 tabular-nums">
                {row.spentText}
              </span>
              <ChevronRight
                aria-hidden
                className="size-[18px] shrink-0 text-ink-3"
              />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
