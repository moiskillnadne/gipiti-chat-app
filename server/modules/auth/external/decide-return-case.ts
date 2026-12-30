export type ReturnCase = "sign_in" | "register" | "confirm_code" | "ask_email";

/**
 * What to do with a person who came back from a service. A known identity
 * signs in whatever else is true. An address alone proves nothing, so an
 * existing account is opened only by our code.
 */
export const decideReturnCase = ({
  hasIdentity,
  hasEmail,
  hasAccountWithEmail,
}: {
  hasIdentity: boolean;
  hasEmail: boolean;
  hasAccountWithEmail: boolean;
}): ReturnCase => {
  if (hasIdentity) {
    return "sign_in";
  }
  if (!hasEmail) {
    return "ask_email";
  }

  return hasAccountWithEmail ? "confirm_code" : "register";
};
