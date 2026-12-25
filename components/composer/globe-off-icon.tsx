import { Globe } from "lucide-react";

/** A struck-through globe: web search is off. */
export function GlobeOffIcon() {
  return (
    <span aria-hidden="true" className="relative inline-flex">
      <Globe className="size-[18px] text-ink-2" strokeWidth={1.7} />
      <span className="-rotate-45 -translate-x-1/2 -translate-y-1/2 absolute top-1/2 left-1/2 h-[1.7px] w-[22px] rounded-full bg-ink-2 shadow-[0_0_0_1.5px_var(--paper-2)]" />
    </span>
  );
}
