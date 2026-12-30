/** The command line flags of `scripts/memory-eval.ts`. */

export class FlagError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FlagError";
  }
}

/** The value of a flag; a flag without one is an error, not a default. */
export const readFlag = (
  args: readonly string[],
  name: string
): string | undefined => {
  const index = args.indexOf(name);
  if (index === -1) {
    return;
  }
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new FlagError(`${name} needs a value`);
  }
  return value;
};

export const readRepeat = (args: readonly string[]): number => {
  const value = readFlag(args, "--repeat");
  if (value === undefined) {
    return 1;
  }
  const repeat = Number(value);
  if (!(Number.isInteger(repeat) && repeat > 0)) {
    throw new FlagError(`--repeat must be a whole number above 0: ${value}`);
  }
  return repeat;
};

export type Holdout = "skip" | "only";

/** Only the account set has hold-out cases, so the scope must say so. */
export const readHoldout = (args: readonly string[]): Holdout | undefined => {
  const value = readFlag(args, "--holdout");
  if (value === undefined) {
    return;
  }
  if (value !== "skip" && value !== "only") {
    throw new FlagError(`--holdout takes "skip" or "only": ${value}`);
  }
  if (readFlag(args, "--scope") !== "account") {
    throw new FlagError("--holdout needs --scope account");
  }
  return value;
};
