/**
 * The error a call to a connected service gets when the balance does not cover
 * it. The model reads these words, and the chat recognises a refused call by
 * them, stored messages included. No imports: the browser loads this file.
 */
export const INTEGRATION_BALANCE_ERROR =
  "Not done: the user's balance does not cover more calls to services. Answer with what you already have and tell the user, in the language of their request, that the balance can be topped up at /account.";
