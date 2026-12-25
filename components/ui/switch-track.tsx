import { cn } from "@/lib/utils";

/** The look of a switch; the row around it is the `role="switch"` control. */
export function SwitchTrack({
  isOn,
  className,
}: {
  isOn: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-[22px] w-9 flex-none items-center rounded-full p-0.5 transition-colors duration-150 ease-canon max-md:h-[30px] max-md:w-[50px] max-md:p-[3px]",
        isOn ? "bg-ink" : "bg-rule-strong",
        className
      )}
    >
      <span
        className={cn(
          "size-[18px] rounded-full bg-white transition-transform duration-150 ease-canon max-md:size-6",
          isOn && "translate-x-3.5 max-md:translate-x-5"
        )}
      />
    </span>
  );
}
