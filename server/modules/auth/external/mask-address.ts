const HIDDEN = "••••••";

/**
 * An address as the confirmation page shows it: `ivan@mail.ru` becomes
 * `i••••••n@mail.ru`. The service named it, not the person at the screen.
 */
export const maskAddress = (email: string): string => {
  const atIndex = email.lastIndexOf("@");
  const local = email.slice(0, atIndex);
  const last = local.length > 1 ? local.slice(-1) : "";

  return `${local.charAt(0)}${HIDDEN}${last}${email.slice(atIndex)}`;
};
