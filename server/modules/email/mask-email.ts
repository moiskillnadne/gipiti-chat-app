/**
 * Hides an address for a log line: `john.doe@gmail.com` becomes
 * `j***@gmail.com`. Without an `@` nothing of the string is kept.
 */
export const maskEmail = (email: string): string => {
  const atIndex = email.lastIndexOf("@");

  if (atIndex <= 0) {
    return "***";
  }

  return `${email.charAt(0)}***${email.slice(atIndex)}`;
};
