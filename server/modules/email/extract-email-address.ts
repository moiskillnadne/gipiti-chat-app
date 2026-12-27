const BRACKETED_ADDRESS_PATTERN = /<([^<>]*)>\s*$/;

/**
 * The bare lower-case address of a sender, which comes as `Name <addr>` or
 * as `addr`.
 */
export const extractEmailAddress = (sender: string): string => {
  const bracketedAddress = sender.match(BRACKETED_ADDRESS_PATTERN)?.[1];

  return (bracketedAddress ?? sender).trim().toLowerCase();
};
