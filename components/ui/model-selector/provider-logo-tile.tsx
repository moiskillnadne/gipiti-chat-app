import { providerLogos } from "@/components/icons/logos";
import type { ChatModel } from "@/lib/ai/models";
import { cn } from "@/lib/utils";

type ProviderLogoTileProps = {
  model: ChatModel;
  /** The model's displayed name: its first letter stands in for a missing logo. */
  name: string;
  /** Side of the square tile, px. */
  size: number;
  /** White tile for a selected row. */
  isOnTint?: boolean;
  className?: string;
};

/** The provider's mark on a small rounded tile; decorative. */
export function ProviderLogoTile({
  model,
  name,
  size,
  isOnTint = false,
  className,
}: ProviderLogoTileProps) {
  const Logo = model.provider ? providerLogos[model.provider] : undefined;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[6px] text-ink-2 transition-colors duration-150 ease-out",
        isOnTint ? "bg-white" : "bg-paper-2",
        className
      )}
      style={{ width: size, height: size }}
    >
      {Logo ? (
        <Logo size={Math.round(size * 0.6)} />
      ) : (
        <span className="font-semibold leading-none">
          {name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}
