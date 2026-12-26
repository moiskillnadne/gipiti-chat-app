import { cn } from "@/lib/utils";
import type { PoolRow } from "../_lib/build-balance-view";
import type { PoolKind } from "../_lib/pool-bar";

const SWATCH_CLASS: Record<PoolKind, string> = {
  subscription: "bg-ink",
  topup: "bg-topup",
};

export function PoolBar({
  hasBar,
  pools,
}: {
  hasBar: boolean;
  pools: PoolRow[];
}) {
  if (!hasBar && pools.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2.5">
      {hasBar && (
        <div
          aria-hidden
          className={cn(
            "flex h-2 gap-0.5 rounded-[4px]",
            pools.length === 0 && "bg-paper-3"
          )}
          data-testid="pool-bar"
        >
          {pools.map(({ kind, amountMinor }) => (
            <span
              className={cn("min-w-1 rounded-[4px]", SWATCH_CLASS[kind])}
              key={kind}
              style={{ flex: `${amountMinor} 0 0` }}
            />
          ))}
        </div>
      )}
      {pools.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {pools.map(({ kind, label, amountText }) => (
            <li
              className="flex items-baseline gap-2.5 text-sm leading-[1.4]"
              key={kind}
            >
              <span
                aria-hidden
                className={cn("size-2 shrink-0 rounded-xs", SWATCH_CLASS[kind])}
              />
              <span className="min-w-0 flex-1 text-ink-3">{label}</span>
              <span className="whitespace-nowrap tabular-nums">
                {amountText}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
