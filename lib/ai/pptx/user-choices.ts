/** Reading the style values a model passed on from the user. */

export const MIN_USER_SIZE = 10;
export const MAX_USER_SIZE = 60;

/** The value when it is one of the allowed ones. */
export const readChoice = <Choice extends string>(
  value: string | undefined,
  allowed: readonly Choice[]
): Choice | undefined => allowed.find((choice) => choice === value);

/** A font size kept within what a slide can show. */
export const clampSize = (
  value: number | undefined,
  name: string
): { size?: number; adjustments: string[] } => {
  if (value === undefined) {
    return { adjustments: [] };
  }
  // 0 also stands for a value that could not be read as a number.
  if (!(value > 0)) {
    return { adjustments: [`${name} is not a size, so it was ignored.`] };
  }
  const size = Math.min(
    MAX_USER_SIZE,
    Math.max(MIN_USER_SIZE, Math.round(value))
  );
  const isClamped = value < MIN_USER_SIZE || value > MAX_USER_SIZE;
  return {
    size,
    adjustments: isClamped
      ? [
          `${name} is kept between ${MIN_USER_SIZE} and ${MAX_USER_SIZE} pt: ${size} pt instead of ${value}.`,
        ]
      : [],
  };
};
