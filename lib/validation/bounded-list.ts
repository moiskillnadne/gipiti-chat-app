import { z } from "zod";

/**
 * A list of at most `maxLength` elements. The length is checked first, so that a
 * longer list is refused without its elements being read.
 */
export const boundedList = <Element extends z.ZodTypeAny>(
  element: Element,
  { minLength = 0, maxLength }: { minLength?: number; maxLength: number }
) => z.array(z.unknown()).max(maxLength).pipe(z.array(element).min(minLength));
