/**
 * The full list takes the whole container; other screens are as tall as they
 * are. The desktop popover also stays inside the room Radix found for it.
 */
export const getHeightClassName = (
  isPhone: boolean,
  isList: boolean
): string => {
  if (isPhone) {
    return isList
      ? "h-(--sheet-max-height)"
      : "max-h-(--sheet-max-height)";
  }
  return isList
    ? "h-[min(600px,calc(100dvh-120px),var(--radix-popover-content-available-height)-2px)]"
    : "max-h-[min(calc(100dvh-120px),var(--radix-popover-content-available-height)-2px)]";
};
