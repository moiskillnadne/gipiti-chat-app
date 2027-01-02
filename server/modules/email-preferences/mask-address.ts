/** The address as the page of a letter's link shows it: `a•••@example.ru`. */
export const maskAddress = (email: string): string => {
  const atIndex = email.lastIndexOf("@");

  return atIndex <= 0 ? "•••" : `${email.charAt(0)}•••${email.slice(atIndex)}`;
};
