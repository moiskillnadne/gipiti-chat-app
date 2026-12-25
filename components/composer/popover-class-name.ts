/**
 * The composer's menus: they grow out of their button. `!` because the base
 * PopoverContent's own enter/exit classes sort later in the CSS.
 */
export const COMPOSER_POPOVER_CLASS_NAME = [
  "overflow-hidden rounded-[14px] border-rule bg-white p-0 shadow-pop",
  "origin-(--radix-popover-content-transform-origin)",
  // A smaller start than the default, longer in than out, and no slide.
  "data-[state=open]:zoom-in-[0.96]! data-[state=closed]:zoom-out-[0.96]!",
  "data-[side=bottom]:slide-in-from-top-0! data-[side=top]:slide-in-from-bottom-0!",
  "data-[state=open]:duration-250 data-[state=closed]:duration-150 ease-out",
  // Reduced motion: fade only, no zoom.
  "motion-reduce:data-[state=open]:zoom-in-100! motion-reduce:data-[state=closed]:zoom-out-100!",
].join(" ");
